import { describe, expect, it } from "vitest";
import { aggregateNearbyCatalogueStock } from "@/lib/nearby-stock";

describe("nearby catalogue stock", () => {
  it("adds available tracked stock for the same catalogue item within the nearby radius", () => {
    const totals = aggregateNearbyCatalogueStock([
      { catalogue_product_id: "bread", track_stock: true, stock_count: 7, is_available: true, distance_m: 1_000 },
      { catalogue_product_id: "bread", track_stock: true, stock_count: 3, is_available: true, distance_m: 6_000 },
      { catalogue_product_id: "bread", track_stock: true, stock_count: 9, is_available: true, distance_m: 6_001 },
      { catalogue_product_id: "bread", track_stock: true, stock_count: 5, is_available: false, distance_m: 2_000 },
      { catalogue_product_id: "other", track_stock: false, stock_count: 10, is_available: true, distance_m: 500 },
      { catalogue_product_id: null, track_stock: true, stock_count: 10, is_available: true, distance_m: 500 },
    ], 6_000);

    expect(totals.get("bread")).toBe(10);
    expect(totals.has("other")).toBe(false);
  });
});
