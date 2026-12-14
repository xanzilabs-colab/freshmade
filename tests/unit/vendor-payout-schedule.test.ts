import { describe, expect, it } from "vitest";
import { vendorPayoutScheduleEligibility } from "@/lib/vendor-payout-schedule";

const vendor = {
  status: "active",
  isDemo: false,
  createdAt: "2026-01-01T00:00:00.000Z",
  statusChangedAt: "2026-01-02T00:00:00.000Z",
  proxyApprovedAt: null,
};

describe("vendor payout schedule eligibility", () => {
  it("requires more than 30 days since the shop became operational", () => {
    const exactThreshold = Date.parse("2026-02-01T00:00:00.000Z");
    expect(vendorPayoutScheduleEligibility(vendor, exactThreshold).eligible).toBe(false);
    expect(vendorPayoutScheduleEligibility(vendor, exactThreshold + 1).eligible).toBe(true);
  });

  it("requires an approved, non-demo shop", () => {
    const now = Date.parse("2026-03-01T00:00:00.000Z");
    expect(vendorPayoutScheduleEligibility({ ...vendor, status: "pending_review" }, now).eligible).toBe(false);
    expect(vendorPayoutScheduleEligibility({ ...vendor, status: "proxy_approved" }, now).eligible).toBe(true);
    expect(vendorPayoutScheduleEligibility({ ...vendor, isDemo: true }, now).eligible).toBe(false);
  });

  it("uses the latest recorded approval or active-status date", () => {
    const result = vendorPayoutScheduleEligibility({
      ...vendor,
      statusChangedAt: "2026-01-01T00:00:00.000Z",
      proxyApprovedAt: "2026-02-01T00:00:00.000Z",
    }, Date.parse("2026-02-20T00:00:00.000Z"));
    expect(result.eligible).toBe(false);
    expect(result.eligibleAt).toBe("2026-03-03T00:00:00.000Z");
  });
});
