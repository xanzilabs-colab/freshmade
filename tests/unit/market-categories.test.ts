import { describe, expect, it } from "vitest";
import { marketBrowseCategories } from "@/lib/market-categories";

describe("marketBrowseCategories", () => {
  it("returns only the approved home-screen category labels in order", () => {
    const categories = marketBrowseCategories([]);

    expect(categories.map((category) => category.name)).toEqual([
      "Shisanyama",
      "Kotas",
      "Plates",
      "Burgers",
      "Chips",
      "Offal",
      "Frozen Treats",
      "Baked",
      "Desserts",
      "Garden",
      "Drinks",
      "Alcohol",
      "Livestock",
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
});
