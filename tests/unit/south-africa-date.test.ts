import { describe, expect, it } from "vitest";
import { isSameSouthAfricanDay, southAfricanDayBounds } from "@/lib/south-africa-date";

describe("South African calendar days", () => {
  it("uses the South African local midnight for daily query bounds", () => {
    expect(southAfricanDayBounds(new Date("2026-12-08T12:00:00.000Z"))).toEqual({
      start: "2026-12-07T22:00:00.000Z",
      end: "2026-12-08T22:00:00.000Z",
    });
  });

  it("treats UTC timestamps on either side of midnight as the correct South African day", () => {
    const today = new Date("2026-12-08T12:00:00.000Z");
    expect(isSameSouthAfricanDay("2026-12-07T22:30:00.000Z", today)).toBe(true);
    expect(isSameSouthAfricanDay("2026-12-07T21:59:59.999Z", today)).toBe(false);
    expect(isSameSouthAfricanDay(null, today)).toBe(false);
  });
});
