import { describe, expect, it } from "vitest";
import { isWithinOpeningHours } from "../../src/lib/vendor-opening-hours";

describe("isWithinOpeningHours", () => {
  it("uses the vendor's South African weekday and local time", () => {
    const mondayAtTenInSouthAfrica = new Date("2026-12-21T08:00:00.000Z");

    expect(isWithinOpeningHours(mondayAtTenInSouthAfrica, [
      { dow: 1, open_time: "09:00:00", close_time: "17:00:00" },
    ])).toBe(true);
  });

  it("returns false outside the configured hours", () => {
    const mondayAtEightInTheEveningInSouthAfrica = new Date("2026-12-21T18:00:00.000Z");

    expect(isWithinOpeningHours(mondayAtEightInTheEveningInSouthAfrica, [
      { dow: 1, open_time: "09:00:00", close_time: "17:00:00" },
    ])).toBe(false);
  });

  it("treats vendors without configured hours as always within hours", () => {
    expect(isWithinOpeningHours(new Date("2026-12-21T18:00:00.000Z"), [])).toBe(true);
  });
});
