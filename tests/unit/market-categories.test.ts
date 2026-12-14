import { describe, expect, it } from "vitest";
import { marketBrowseCategories } from "@/lib/market-categories";
import {
  marketplaceCategoryIdsForSelection,
  marketplaceServiceForCategory,
} from "@/lib/marketplace-services";

describe("marketBrowseCategories", () => {
  it("returns only the approved home-screen category labels in order", () => {
    const categories = marketBrowseCategories([]);

    expect(categories.map((category) => category.name)).toEqual([
      "Food",
      "Desserts",
      "Kotas",
      "Drinks",
      "Frozen Treats",
      "Alcohol",
      "Chips",
      "Wings",
      "Shisanyama",
      "Plates",
      "Burgers",
      "Baked",
      "Garden",
      "Livestock",
      "Spaza & Groceries",
      "Hubbly",
    ]);
  });

  it("includes each selected category and its descendants for filtering", () => {
    const categories = marketBrowseCategories([
      { id: "food-parent", slug: "street-food-kotas", parent_id: null },
      { id: "kotas", slug: "kotas", parent_id: "food-parent" },
      { id: "kota-specials", slug: "kota-specials", parent_id: "kotas" },
      { id: "unrelated", slug: "beer-ciders", parent_id: null },
    ]);

    expect(categories.find((category) => category.name === "Kotas")?.categoryIds).toEqual([
      "food-parent",
      "kotas",
      "kota-specials",
    ]);
  });

  it("includes the new spaza and hubbly vendor subcategories", () => {
    const categories = marketBrowseCategories([
      { id: "spaza", slug: "spaza-shops", parent_id: null },
      { id: "pantry", slug: "spaza-pantry", parent_id: "spaza" },
      { id: "hubbly", slug: "hubbly-products", parent_id: null },
      { id: "accessories", slug: "hubbly-accessories", parent_id: "hubbly" },
    ]);

    expect(categories.find((category) => category.slug === "spaza")?.categoryIds).toEqual(["spaza", "pantry"]);
    expect(categories.find((category) => category.slug === "hubbly")?.categoryIds).toEqual(["hubbly", "accessories"]);
  });
});

describe("marketplace browse scopes", () => {
  const categories = marketBrowseCategories([
    { id: "food-parent", slug: "street-food-kotas", parent_id: null },
    { id: "kotas", slug: "kotas", parent_id: "food-parent" },
    { id: "beer", slug: "beer-ciders", parent_id: null },
    { id: "spaza", slug: "spaza-shops", parent_id: null },
    { id: "drinks", slug: "drinks-snacks", parent_id: null },
  ]);

  it("maps food selections to food-only vendors and sections", () => {
    const ids = marketplaceCategoryIdsForSelection("food", categories, "food");

    expect(ids).toContain("food-parent");
    expect(ids).toContain("kotas");
    expect(ids).not.toContain("beer");
    expect(ids).not.toContain("spaza");
  });

  it("uses the full service scope for a root selection", () => {
    const ids = marketplaceCategoryIdsForSelection("spaza", categories, "spaza");

    expect(ids).toContain("spaza");
    expect(ids).toContain("drinks");
    expect(ids).not.toContain("beer");
  });

  it("keeps overlapping categories inside the service selected in Browse", () => {
    const ids = marketplaceCategoryIdsForSelection("drinks", categories, "spaza");

    expect(ids).toEqual(["drinks"]);
    expect(marketplaceServiceForCategory("food")?.id).toBe("food");
    expect(marketplaceServiceForCategory("alcohol")?.id).toBe("liquor");
  });
});
