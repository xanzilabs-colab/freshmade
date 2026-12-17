import { describe, expect, it } from "vitest";
import {
  effectiveMinimumOrderCents,
  getMinimumOrderViolations,
  LIQUOR_MINIMUM_ORDER_CENTS,
  SHOP_MINIMUM_ORDER_CENTS,
  FOOD_MINIMUM_ORDER_CENTS,
} from "../src/lib/minimum-order";

describe("getMinimumOrderViolations", () => {
  it("checks each shop against its own minimum using the item subtotal", () => {
    const violations = getMinimumOrderViolations([
      { vendorId: "shop-a", quantity: 1, unitPriceCents: 2_500 },
      { vendorId: "shop-a", quantity: 1, unitPriceCents: 1_000 },
      { vendorId: "shop-b", quantity: 2, unitPriceCents: 2_000 },
    ], [
      { id: "shop-a", business_name: "Shop A", minimum_order_cents: 4_000 },
      { id: "shop-b", business_name: "Shop B", minimum_order_cents: 4_000 },
    ]);

    expect(violations).toEqual([{
      vendorId: "shop-a",
      businessName: "Shop A",
      subtotalCents: 3_500,
      minimumOrderCents: 4_000,
      shortfallCents: 500,
    }]);
  });

  it("allows orders that meet the threshold and shops with no minimum", () => {
    expect(getMinimumOrderViolations([
      { vendorId: "shop-a", quantity: 2, unitPriceCents: 2_000 },
    ], [
      { id: "shop-a", business_name: "Shop A", minimum_order_cents: 4_000 },
      { id: "shop-b", business_name: "Shop B", minimum_order_cents: 0 },
    ])).toEqual([]);
  });

  it("applies platform floors while allowing food shops to set a higher store minimum", () => {
    const categories = [
      { id: "food", slug: "restaurants-fast-food", parent_id: null },
      { id: "burger", slug: "burgers-fast-food-mains", parent_id: "food" },
      { id: "liquor", slug: "liquor-stores", parent_id: null },
      { id: "wine", slug: "wine-spirits", parent_id: "liquor" },
      { id: "spaza", slug: "spaza-shops", parent_id: null },
    ];

    expect(effectiveMinimumOrderCents(4_000, "burger", categories)).toBe(FOOD_MINIMUM_ORDER_CENTS);
    expect(effectiveMinimumOrderCents(12_000, "burger", categories)).toBe(12_000);
    expect(effectiveMinimumOrderCents(4_000, "spaza", categories)).toBe(SHOP_MINIMUM_ORDER_CENTS);
    expect(effectiveMinimumOrderCents(20_000, "spaza", categories)).toBe(SHOP_MINIMUM_ORDER_CENTS);
    expect(effectiveMinimumOrderCents(4_000, "wine", categories)).toBe(LIQUOR_MINIMUM_ORDER_CENTS);
    expect(effectiveMinimumOrderCents(20_000, "liquor", categories)).toBe(LIQUOR_MINIMUM_ORDER_CENTS);
  });
});
