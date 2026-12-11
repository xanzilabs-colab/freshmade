import { describe, expect, it } from "vitest";
import { applyDiscountCode, priceLines, type DiscountCodePromo } from "../src/lib/pricing";

const code: DiscountCodePromo = {
  id: "discount-promo",
  type: "percent",
  percent_off: 20,
  amount_off_cents: null,
  bundle_price_cents: null,
  items: [{ product_id: "eligible", quantity: 1 }],
  discountCode: "FRESH-1234567890",
};

describe("applyDiscountCode", () => {
  it("discounts matching items without stacking with automatic promotions", () => {
    const automatic = priceLines([
      { productId: "eligible", qty: 1, unitPrice: 1000 },
      { productId: "regular", qty: 2, unitPrice: 500 },
    ], [{
      id: "automatic-promo",
      type: "percent",
      percent_off: 10,
      amount_off_cents: null,
      bundle_price_cents: null,
      items: [{ product_id: "regular", quantity: 1 }],
    }]);

    expect(applyDiscountCode(automatic, [code])).toEqual([
      { productId: "eligible", qty: 1, unitPrice: 1000, discount: 200, promotionId: "discount-promo" },
      { productId: "regular", qty: 2, unitPrice: 500, discount: 100, promotionId: "automatic-promo" },
    ]);
  });

  it("caps rand-off discounts below the item price", () => {
    const amountCode: DiscountCodePromo = {
      ...code,
      type: "amount",
      percent_off: null,
      amount_off_cents: 500,
    };
    expect(applyDiscountCode([
      { productId: "eligible", qty: 2, unitPrice: 300, discount: 0, promotionId: null },
    ], [amountCode])[0].discount).toBe(598);
  });
});
