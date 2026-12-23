type VendorHours = { dow: number; open_time: string; close_time: string };

export function isWithinOpeningHours(now: Date, hours: VendorHours[]) {
  if (hours.length === 0) return true;

  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Africa/Johannesburg",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  const dayByName: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  const currentDay = dayByName[values.weekday];
  const currentTime = Number(values.hour) * 3600 + Number(values.minute) * 60 + Number(values.second);
  const toSeconds = (time: string) => {
    const [hour, minute, second = 0] = time.split(":").map(Number);
    return hour * 3600 + minute * 60 + second;
  };

  return hours.some((schedule) => schedule.dow === currentDay
    && currentTime >= toSeconds(schedule.open_time)
    && currentTime <= toSeconds(schedule.close_time));
}
