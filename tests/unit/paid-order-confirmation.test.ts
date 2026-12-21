import { describe, expect, it } from "vitest";
import { shouldWaitForPaidOrder } from "@/lib/paid-order-confirmation";

describe("paid order confirmation", () => {
  it("keeps checking until the paid checkout has an order", () => {
    expect(shouldWaitForPaidOrder("unpaid", false)).toBe(true);
    expect(shouldWaitForPaidOrder("paid", false)).toBe(true);
    expect(shouldWaitForPaidOrder("paid", true)).toBe(false);
  });

  it("stops checking when payment failed or was refunded", () => {
    expect(shouldWaitForPaidOrder("failed", false)).toBe(false);
    expect(shouldWaitForPaidOrder("refunded", false)).toBe(false);
    expect(shouldWaitForPaidOrder("partially_refunded", false)).toBe(false);
  });
});
