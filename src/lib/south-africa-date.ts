import { fromZonedTime } from "date-fns-tz";

const SOUTH_AFRICA_TIME_ZONE = "Africa/Johannesburg";
const dateFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: SOUTH_AFRICA_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function dateKey(date: Date) {
  const parts = dateFormatter.formatToParts(date);
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;
  if (!year || !month || !day) throw new RangeError("Could not format the South African calendar date.");
  return `${year}-${month}-${day}`;
}

function nextDateKey(key: string) {
  const [year, month, day] = key.split("-").map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + 1));
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}-${String(next.getUTCDate()).padStart(2, "0")}`;
}

export function southAfricanDayBounds(date = new Date()) {
  const today = dateKey(date);
  const tomorrow = nextDateKey(today);
  return {
    start: fromZonedTime(`${today}T00:00:00`, SOUTH_AFRICA_TIME_ZONE).toISOString(),
    end: fromZonedTime(`${tomorrow}T00:00:00`, SOUTH_AFRICA_TIME_ZONE).toISOString(),
  };
}

export function isSameSouthAfricanDay(value: string | null | undefined, date = new Date()) {
  if (!value) return false;
  const valueDate = new Date(value);
  return Number.isFinite(valueDate.getTime()) && dateKey(valueDate) === dateKey(date);
}
