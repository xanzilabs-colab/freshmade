import { describe, expect, it } from "vitest";
import { matchesShopCatalogueCategory } from "@/lib/shop-catalogue-category";

describe("matchesShopCatalogueCategory", () => {
  it("filters a liquor department down to the selected Beer subcategory", () => {
    const beer = { name: "Castle Lager", departmentName: "Liquor, Beer & Wine", categoryName: "Beer" };
    const wine = { name: "Chenin Blanc", departmentName: "Liquor, Beer & Wine", categoryName: "Wines" };

    expect(matchesShopCatalogueCategory(beer, "Beer")).toBe(true);
    expect(matchesShopCatalogueCategory(wine, "Beer")).toBe(false);
    expect(matchesShopCatalogueCategory(beer, "Liquor (18+)")).toBe(true);
    expect(matchesShopCatalogueCategory(wine, "Liquor (18+)")).toBe(true);
  });

  it("allows all products in a selected department and keeps food categories out of Shop", () => {
    const produce = { name: "Tomatoes", departmentName: "Fresh Produce", categoryName: "Vegetables" };
    const kota = { name: "Kota", departmentName: "Food", categoryName: "Street food" };

    expect(matchesShopCatalogueCategory(produce, "Fresh Produce")).toBe(true);
    expect(matchesShopCatalogueCategory(kota, "Food")).toBe(false);
    expect(matchesShopCatalogueCategory(kota, "All items")).toBe(true);
  });
});
