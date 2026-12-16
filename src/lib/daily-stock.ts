const SOUTH_AFRICA_TIME_ZONE = "Africa/Johannesburg";
const DAILY_STOCK_RESET_HOUR = 8;
const DAY_MS = 24 * 60 * 60 * 1000;

const southAfricaClock = new Intl.DateTimeFormat("en-CA", {
  timeZone: SOUTH_AFRICA_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  hourCycle: "h23",
});

export const DAILY_STOCK_RESET_TIME = "08:00";

export function dailyStockCycleStart(now: Date) {
  const parts = Object.fromEntries(southAfricaClock.formatToParts(now).map(({ type, value }) => [type, value]));
  const localHour = Number(parts.hour);
  const localDayStart = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day));
  const cycleDayStart = localDayStart - (localHour < DAILY_STOCK_RESET_HOUR ? DAY_MS : 0);

  // South Africa is UTC+02:00, so the 08:00 local reset is 06:00 UTC.
  return new Date(cycleDayStart + 6 * 60 * 60 * 1000);
}

export function isDailyStockConfirmationCurrent(updatedAt: string | null, now = new Date()) {
  if (!updatedAt) return false;
  const updatedAtMs = Date.parse(updatedAt);
  return Number.isFinite(updatedAtMs)
    && updatedAtMs >= dailyStockCycleStart(now).getTime()
    && updatedAtMs <= now.getTime();
}
