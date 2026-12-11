import { describe, expect, it } from "vitest";
import { getMinimumOrderViolations } from "../src/lib/minimum-order";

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
});
