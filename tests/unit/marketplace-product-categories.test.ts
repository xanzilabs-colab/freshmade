import { describe, expect, it } from "vitest";
import { filterMarketplaceProductsByCategories } from "@/lib/marketplace-product-categories";

describe("filterMarketplaceProductsByCategories", () => {
  const products = [
    { id: "kota", name: "Classic Kota", menu_category: "Lunch" },
    { id: "wings", name: "BBQ Wings", menu_category: "Grill" },
    { id: "brownie", name: "Chocolate Brownie", menu_category: "Desserts" },
  ];

  it("returns only products matching any selected menu category", () => {
    expect(filterMarketplaceProductsByCategories(products, ["Kotas"]).map((product) => product.id)).toEqual(["kota"]);
    expect(filterMarketplaceProductsByCategories(products, ["Wings", "Desserts"]).map((product) => product.id))
      .toEqual(["wings", "brownie"]);
  });

  it("restores every product when no category is selected", () => {
    expect(filterMarketplaceProductsByCategories(products, [])).toBe(products);
  });

  it("returns no products when none match the selected category", () => {
    expect(filterMarketplaceProductsByCategories(products, ["Frozen Treats"])).toEqual([]);
  });
});
