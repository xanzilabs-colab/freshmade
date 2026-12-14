import { describe, expect, it } from "vitest";
import { marketBrowseCategories } from "@/lib/market-categories";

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
