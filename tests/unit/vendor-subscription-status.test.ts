import { describe, expect, it } from "vitest";
import { vendorSubscriptionState } from "@/lib/vendor-subscription-status";

describe("vendor subscription status", () => {
  const now = Date.parse("2026-12-30T20:12:43.719Z");

  it("keeps a new inactive vendor's unexpired trial from appearing expired", () => {
    expect(vendorSubscriptionState("trial", "2027-01-06T20:12:43.719Z", false, now)).toBe("trial");
  });

  it("marks a subscription expired only after its end time", () => {
    expect(vendorSubscriptionState("trial", "2026-12-30T20:12:43.718Z", false, now)).toBe("expired");
  });

  it("distinguishes an inactive paid subscription from an expired one", () => {
    expect(vendorSubscriptionState("weekly", "2027-01-06T20:12:43.719Z", false, now)).toBe("paused");
    expect(vendorSubscriptionState("weekly", "2027-01-06T20:12:43.719Z", true, now)).toBe("active");
  });
});
