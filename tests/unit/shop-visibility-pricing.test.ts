import { describe, expect, it } from "vitest";
import { shopVisibilityPriceCents } from "@/lib/shop-visibility-pricing";

const pricing = [
  { type: "sponsored_product", duration_days: 1, price_cents: 3500, is_active: true },
  { type: "sponsored_product", duration_days: 2, price_cents: 6500, is_active: true },
  { type: "sponsored_product", duration_days: 3, price_cents: 9000, is_active: true },
  { type: "sponsored_product", duration_days: 5, price_cents: 15000, is_active: true },
  { type: "sponsored_product", duration_days: 7, price_cents: 20000, is_active: true },
  { type: "sponsored_product", duration_days: null, price_cents: 2500, is_active: true },
];

describe("shop visibility pricing", () => {
  it("uses configured standard prices and bundles", () => {
    expect(shopVisibilityPriceCents(pricing, [], "sponsored_product", 1)).toBe(3500);
    expect(shopVisibilityPriceCents(pricing, [], "sponsored_product", 5)).toBe(15000);
  });

  it("applies the highest eligible custom-duration discount", () => {
    const discounts = [
      { type: "sponsored_product", discount_from_days: 7, discount_percent: 0, is_active: true },
      { type: "sponsored_product", discount_from_days: 14, discount_percent: 10, is_active: true },
      { type: "sponsored_product", discount_from_days: 30, discount_percent: 20, is_active: true },
    ];
    expect(shopVisibilityPriceCents(pricing, discounts, "sponsored_product", 10)).toBe(25000);
    expect(shopVisibilityPriceCents(pricing, discounts, "sponsored_product", 14)).toBe(31500);
    expect(shopVisibilityPriceCents(pricing, discounts, "sponsored_product", 30)).toBe(60000);
  });

  it("does not offer inactive pricing or invalid durations", () => {
    expect(shopVisibilityPriceCents([{ ...pricing[0], is_active: false }], [], "sponsored_product", 1)).toBeNull();
    expect(shopVisibilityPriceCents(pricing, [], "sponsored_product", 6)).toBeNull();
    expect(shopVisibilityPriceCents(pricing, [], "sponsored_product", 366)).toBeNull();
  });
});
