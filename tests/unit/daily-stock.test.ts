import { describe, expect, it } from "vitest";
import { dailyStockCycleStart, isDailyStockConfirmationCurrent } from "@/lib/daily-stock";

describe("daily stock confirmation cycle", () => {
  it("keeps yesterday's confirmation valid before 08:00 South Africa time", () => {
    const now = new Date("2026-12-16T05:59:59.000Z");
    expect(dailyStockCycleStart(now).toISOString()).toBe("2026-12-15T06:00:00.000Z");
    expect(isDailyStockConfirmationCurrent("2026-12-15T06:30:00.000Z", now)).toBe(true);
  });

  it("expires the previous confirmation at 08:00 and accepts a fresh one", () => {
    const now = new Date("2026-12-16T06:00:00.000Z");
    expect(dailyStockCycleStart(now).toISOString()).toBe(now.toISOString());
    expect(isDailyStockConfirmationCurrent("2026-12-15T06:30:00.000Z", now)).toBe(false);
    expect(isDailyStockConfirmationCurrent(now.toISOString(), now)).toBe(true);
  });

  it("rejects missing and future confirmations", () => {
    const now = new Date("2026-12-16T08:00:00.000Z");
    expect(isDailyStockConfirmationCurrent(null, now)).toBe(false);
    expect(isDailyStockConfirmationCurrent("2026-12-16T08:01:00.000Z", now)).toBe(false);
  });
});
