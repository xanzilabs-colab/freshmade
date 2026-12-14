import { describe, expect, it } from "vitest";
import { paymentOptionMatchesFulfilment, paymentOptionRoute } from "../../src/lib/payments/options";

describe("payment option routing", () => {
  it("maps online wallet, card, and EFT choices to Paystack channels", () => {
    expect(paymentOptionRoute("apple_pay")).toEqual({ manual: false, online: true, wallet: false, paymentMethod: "card" });
    expect(paymentOptionRoute("google_pay")).toEqual({ manual: false, online: true, wallet: false, paymentMethod: "card" });
    expect(paymentOptionRoute("saved_card")).toEqual({ manual: false, online: true, wallet: false, paymentMethod: "card" });
    expect(paymentOptionRoute("pay_online")).toEqual({ manual: false, online: true, wallet: false, paymentMethod: "eft" });
    expect(paymentOptionRoute("wallet")).toEqual({ manual: false, online: false, wallet: true, paymentMethod: "card" });
  });

  it("keeps handoff choices unpaid and matches their fulfilment method", () => {
    expect(paymentOptionRoute("cash_delivery")).toEqual({ manual: true, online: false, wallet: false, paymentMethod: "cash" });
    expect(paymentOptionRoute("card_collection")).toEqual({ manual: true, online: false, wallet: false, paymentMethod: "card" });
    expect(paymentOptionMatchesFulfilment("cash_delivery", "delivery")).toBe(true);
    expect(paymentOptionMatchesFulfilment("cash_delivery", "collection")).toBe(false);
  });
});
