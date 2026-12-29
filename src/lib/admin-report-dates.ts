import { fromZonedTime } from "date-fns-tz";

export type AdminReportPeriod = "all" | "today" | "week" | "custom";

const TIME_ZONE = "Africa/Johannesburg";
const datePattern = /^\d{4}-\d{2}-\d{2}$/;

function localDateKey(date: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (type: string) => parts.find((value) => value.type === type)?.value;
  const year = part("year");
  const month = part("month");
  const day = part("day");
  if (!year || !month || !day) throw new RangeError("Could not format the South African calendar date.");
  return `${year}-${month}-${day}`;
}

function shiftDateKey(value: string, days: number) {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

function isValidDateKey(value: string) {
  if (!datePattern.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const normalized = new Date(Date.UTC(year, month - 1, day));
  return normalized.getUTCFullYear() === year
    && normalized.getUTCMonth() + 1 === month
    && normalized.getUTCDate() === day;
}

function zonedMidnight(value: string) {
  return fromZonedTime(`${value}T00:00:00`, TIME_ZONE).toISOString();
}

export function resolveAdminReportRange(
  period: AdminReportPeriod,
  from?: string | null,
  to?: string | null,
  now = new Date(),
) {
  if (period === "all") return { from: null, to: null };

  const today = localDateKey(now);
  if (period === "today") {
    return { from: zonedMidnight(today), to: zonedMidnight(shiftDateKey(today, 1)) };
  }
  if (period === "week") {
    const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
    const daysSinceMonday = (weekday + 6) % 7;
    return {
      from: zonedMidnight(shiftDateKey(today, -daysSinceMonday)),
      to: zonedMidnight(shiftDateKey(today, 1)),
    };
  }
  if (period !== "custom" || !from || !to || !isValidDateKey(from) || !isValidDateKey(to) || from > to) {
    throw new RangeError("Choose a valid custom date range.");
  }
  return { from: zonedMidnight(from), to: zonedMidnight(shiftDateKey(to, 1)) };
}
