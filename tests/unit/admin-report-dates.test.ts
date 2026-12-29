import { describe, expect, it } from "vitest";
import { resolveAdminReportRange } from "../../src/lib/admin-report-dates";

describe("resolveAdminReportRange", () => {
  const now = new Date("2027-03-10T12:00:00.000Z");

  it("uses South African calendar-day boundaries for today", () => {
    expect(resolveAdminReportRange("today", undefined, undefined, now)).toEqual({
      from: "2027-03-09T22:00:00.000Z",
      to: "2027-03-10T22:00:00.000Z",
    });
  });

  it("uses Monday through today for the current South African week", () => {
    expect(resolveAdminReportRange("week", undefined, undefined, now)).toEqual({
      from: "2027-03-07T22:00:00.000Z",
      to: "2027-03-10T22:00:00.000Z",
    });
  });

  it("includes the selected end date in custom ranges", () => {
    expect(resolveAdminReportRange("custom", "2027-03-01", "2027-03-02", now)).toEqual({
      from: "2027-02-28T22:00:00.000Z",
      to: "2027-03-02T22:00:00.000Z",
    });
  });

  it("rejects invalid or reversed custom ranges", () => {
    expect(() => resolveAdminReportRange("custom", "2027-02-30", "2027-03-02", now)).toThrow(RangeError);
    expect(() => resolveAdminReportRange("custom", "2027-03-03", "2027-03-02", now)).toThrow(RangeError);
  });
});
