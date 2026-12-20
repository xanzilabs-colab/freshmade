import { describe, expect, it } from "vitest";
import { shopListTracking } from "@/lib/shop-list-tracking";

describe("Shop List tracking", () => {
  it("does not claim payment before acceptance or payment confirmation", () => {
    expect(shopListTracking({ listStatus: "submitted", paymentStatus: "unpaid", runStatus: "open" })).toMatchObject({
      status: "submitted",
      label: "Waiting for a shopper",
      step: 1,
    });
    expect(shopListTracking({ listStatus: "claimed", paymentStatus: "unpaid", runStatus: "claimed" }).label)
      .toBe("Shopper accepted · payment due");
  });

  it("shows confirmed payment separately from the driver lifecycle", () => {
    expect(shopListTracking({ listStatus: "claimed", paymentStatus: "paid", runStatus: "claimed" })).toMatchObject({
      status: "claimed",
      label: "Payment confirmed · shopper can start",
      step: 3,
    });
    expect(shopListTracking({ listStatus: "paid", paymentStatus: "paid", runStatus: "open" }).label)
      .toBe("Payment received · waiting for a shopper");
    expect(shopListTracking({ listStatus: "shopping", paymentStatus: "paid", runStatus: "shopping" }).label)
      .toBe("Shopping in progress");
    expect(shopListTracking({ listStatus: "out_for_delivery", paymentStatus: "paid", runStatus: "out_for_delivery" }).label)
      .toBe("Out for delivery");
  });

  it("identifies expired unpaid claims as reopened requests", () => {
    expect(shopListTracking({
      listStatus: "claimed",
      paymentStatus: "unpaid",
      runStatus: "claimed",
      claimExpiresAt: "2026-01-01T00:00:00Z",
      now: Date.parse("2026-01-01T00:01:00Z"),
    })).toMatchObject({ status: "claim_expired", claimExpired: true, step: 2 });
  });

  it("uses the run state when duplicated list and run states disagree", () => {
    expect(shopListTracking({
      listStatus: "claimed",
      paymentStatus: "unpaid",
      runStatus: "open",
    })).toMatchObject({ status: "submitted", label: "Waiting for a shopper" });
    expect(shopListTracking({
      listStatus: "shopping",
      paymentStatus: "unpaid",
      runStatus: "shopping",
    }).label).toBe("Payment status needs attention");
  });
});
