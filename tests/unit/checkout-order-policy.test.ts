import { describe, expect, it } from "vitest";
import { isSuccessfulCheckoutPayment, shouldCreateOrderAtCheckout } from "../../src/lib/checkout-order-policy";

describe("checkout order creation policy", () => {
  it("creates delivery payment orders at checkout only for COD and card-on-delivery", () => {
    expect(shouldCreateOrderAtCheckout("cash_delivery", "delivery")).toBe(true);
    expect(shouldCreateOrderAtCheckout("card_delivery", "delivery")).toBe(true);
    expect(shouldCreateOrderAtCheckout("cash_collection", "collection")).toBe(false);
    expect(shouldCreateOrderAtCheckout("card_collection", "collection")).toBe(false);
    expect(shouldCreateOrderAtCheckout("card", "delivery")).toBe(false);
  });

  it("only accepts successful payment status for webhook order creation", () => {
    expect(isSuccessfulCheckoutPayment("paid")).toBe(true);
    for (const status of ["failed", "cancelled", "abandoned", "pending"]) {
      expect(isSuccessfulCheckoutPayment(status)).toBe(false);
    }
  });
});
