import { fromZonedTime } from "date-fns-tz";

const SOUTH_AFRICA_TIME_ZONE = "Africa/Johannesburg";
export const SHOP_SCHEDULE_BUFFER_MINUTES = 90;

export type ShopVendorHours = {
  dow: number;
  open_time: string;
  close_time: string;
};

export type ShopQueueOrder = {
  status: string;
  prep_minutes: number | null;
  ready_eta: string | null;
  awaiting_since: string | null;
  created_at: string;
  scheduled_release_at: string | null;
};

export function isMissingScheduledShopSchema(error: { code?: string; message?: string }) {
  const message = error.message ?? "";
  return (error.code === "42703"
    && (message.includes("orders.scheduled_release_at") || message.includes("orders.scheduled_delivery_at")))
    || (error.code === "22P02" && message.includes("order_status: scheduled"));
}

function localDateKey(date: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: SOUTH_AFRICA_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;
  if (!year || !month || !day) throw new RangeError("Could not format the South African calendar date.");
  return `${year}-${month}-${day}`;
}

function addCalendarDays(key: string, days: number) {
  const [year, month, day] = key.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

function minutesFromClock(value: string) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/.exec(value);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

function nextOpenSlot(after: Date, hours: readonly ShopVendorHours[]) {
  const startDate = localDateKey(after);
  for (let offset = 0; offset <= 14; offset += 1) {
    const date = addCalendarDays(startDate, offset);
    const [year, month, day] = date.split("-").map(Number);
    const dayOfWeek = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    const dayHours = hours.find((item) => item.dow === dayOfWeek);
    if (!dayHours) continue;
    const openMinutes = minutesFromClock(dayHours.open_time);
    const closeMinutes = minutesFromClock(dayHours.close_time);
    if (openMinutes === null || closeMinutes === null || closeMinutes <= openMinutes) continue;
    const opensAt = fromZonedTime(`${date}T${dayHours.open_time}`, SOUTH_AFRICA_TIME_ZONE);
    const closesAt = fromZonedTime(`${date}T${dayHours.close_time}`, SOUTH_AFRICA_TIME_ZONE);
    if (closesAt <= after) continue;
    return { opensAt: opensAt > after ? opensAt : after, closesAt };
  }
  return null;
}

export function estimateShopSchedule(
  now: Date,
  hours: readonly ShopVendorHours[],
  queue: readonly ShopQueueOrder[],
  defaultPrepMinutes: number,
) {
  const firstSlot = nextOpenSlot(now, hours);
  if (!firstSlot) return null;

  let releaseAt = firstSlot.opensAt;
  const waitingOrders = queue
    .filter((order) => order.status === "confirmed" || order.status === "awaiting_vendor")
    .slice()
    .sort((a, b) => (a.awaiting_since ?? a.created_at).localeCompare(b.awaiting_since ?? b.created_at));
  const preparingOrders = queue.filter((order) => order.status === "preparing");
  for (const order of preparingOrders) {
    const readyAt = order.ready_eta ? new Date(order.ready_eta) : null;
    if (readyAt && Number.isFinite(readyAt.getTime())) {
      if (readyAt > releaseAt) releaseAt = readyAt;
    } else {
      releaseAt = new Date(releaseAt.getTime() + Math.max(1, order.prep_minutes ?? defaultPrepMinutes) * 60_000);
    }
  }
  for (const order of waitingOrders) {
    releaseAt = new Date(releaseAt.getTime() + Math.max(1, order.prep_minutes ?? defaultPrepMinutes) * 60_000);
  }

  const scheduledOrders = queue
    .filter((order) => order.status === "scheduled" && order.scheduled_release_at)
    .slice()
    .sort((a, b) => (a.scheduled_release_at ?? "").localeCompare(b.scheduled_release_at ?? ""));
  for (const order of scheduledOrders) {
    const scheduledAt = new Date(order.scheduled_release_at!);
    if (!Number.isFinite(scheduledAt.getTime()) || scheduledAt > releaseAt) continue;
    releaseAt = new Date(Math.max(releaseAt.getTime(), scheduledAt.getTime())
      + Math.max(SHOP_SCHEDULE_BUFFER_MINUTES, order.prep_minutes ?? 0) * 60_000);
  }

  let releaseSlot = nextOpenSlot(releaseAt, hours);
  if (!releaseSlot) return null;
  if (releaseAt < releaseSlot.opensAt) releaseAt = releaseSlot.opensAt;
  if (releaseAt >= releaseSlot.closesAt) {
    releaseSlot = nextOpenSlot(releaseSlot.closesAt, hours);
    if (!releaseSlot) return null;
    releaseAt = releaseSlot.opensAt;
  }

  return {
    releaseAt,
    deliveryAt: new Date(releaseAt.getTime() + SHOP_SCHEDULE_BUFFER_MINUTES * 60_000),
  };
}
