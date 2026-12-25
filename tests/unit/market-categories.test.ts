import { describe, expect, it } from "vitest";
import { marketBrowseCategories } from "@/lib/market-categories";
import {
  marketplaceCategoryIdsForSelection,
  marketplaceServiceForCategory,
} from "@/lib/marketplace-services";
import {
  productMatchesMarketplaceCategory,
  vendorMatchesMarketplaceCategory,
} from "@/lib/marketplace-product-categories";

describe("marketBrowseCategories", () => {
  it("returns only the approved home-screen category labels in order", () => {
    const categories = marketBrowseCategories([]);

    expect(categories.map((category) => category.name)).toEqual([
      "Food",
      "Fresh from local markets",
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

  it("exposes departments belonging to an aggregate browse category", () => {
    const categories = marketBrowseCategories([
      { id: "liquor", slug: "liquor-stores", name: "Liquor Stores", parent_id: null },
      { id: "beer", slug: "beer-ciders", name: "Beer & Ciders", parent_id: "liquor" },
      { id: "spaza", slug: "spaza-shops", name: "Spaza Shops", parent_id: null },
    ]);

    expect(categories.find((category) => category.slug === "alcohol")?.departments).toEqual([
      { id: "liquor", slug: "liquor-stores", name: "Liquor Stores", parent_id: null },
      { id: "beer", slug: "beer-ciders", name: "Beer & Ciders", parent_id: "liquor" },
    ]);
  });

  it("uses master catalogue liquor subcategories instead of vendor taxonomy", () => {
    const categories = marketBrowseCategories(
      [{ id: "liquor", slug: "liquor-stores", name: "Liquor Stores", parent_id: null }],
      [{ id: "liquor-department", name: "Wine, Beer & Spirits (18+)", sort_order: 110 }],
      [
        { id: "beer", department_id: "liquor-department", name: "Beer", sort_order: 10 },
        { id: "spirits", department_id: "liquor-department", name: "Spirits", sort_order: 70 },
      ],
    );

    expect(categories.find((category) => category.slug === "alcohol")?.departments).toEqual([
      {
        id: "liquor-department",
        slug: "wine-beer-spirits-18",
        name: "Wine, Beer & Spirits (18+)",
        parent_id: null,
        subcategories: [
          { id: "beer", slug: "beer", name: "Beer", parent_id: "liquor-department", subcategories: [] },
          expect.objectContaining({ id: "spirits", slug: "spirits", name: "Spirits", parent_id: "liquor-department" }),
        ],
      },
    ]);
  });

  it("keeps non-grocery departments out of the Groceries hierarchy", () => {
    const categories = marketBrowseCategories([], [
      { id: "pantry", name: "Pantry", sort_order: 10 },
      { id: "drinks", name: "Drinks & Juices", sort_order: 20 },
      { id: "liquor", name: "Wine, Beer & Spirits (18+)", sort_order: 30 },
      { id: "hubbly", name: "Vapes & Nicotine (18+)", sort_order: 40 },
      { id: "garden", name: "Garden & Pool", sort_order: 50 },
      { id: "baby", name: "Baby & Mom", sort_order: 60 },
    ]);

    expect(categories.find((category) => category.slug === "spaza")?.departments.map((department) => department.name))
      .toEqual(["Pantry", "Drinks & Juices", "Baby & Mom"]);
    expect(categories.find((category) => category.slug === "alcohol")?.departments.map((department) => department.name))
      .toEqual(["Wine, Beer & Spirits (18+)"]);
    expect(categories.find((category) => category.slug === "hubbly")?.departments.map((department) => department.name))
      .toEqual(["Vapes & Nicotine (18+)"]);
  });

  it("uses every active spirit subcategory from the master catalogue", () => {
    const categories = marketBrowseCategories(
      [{ id: "liquor", slug: "liquor-stores", name: "Liquor Stores", parent_id: null }],
      [{ id: "liquor-department", name: "Wine, Beer & Spirits (18+)", sort_order: 110 }],
      [
        { id: "spirits", department_id: "liquor-department", name: "Spirits", sort_order: 70 },
      ],
      [
        { id: "brandy", category_id: "spirits", name: "Brandy", sort_order: 1 },
        { id: "cane", category_id: "spirits", name: "Cane Spirit", sort_order: 2 },
        { id: "cognac", category_id: "spirits", name: "Cognac", sort_order: 3 },
        { id: "gin", category_id: "spirits", name: "Gin", sort_order: 4 },
        { id: "rum", category_id: "spirits", name: "Rum", sort_order: 5 },
        { id: "tequila", category_id: "spirits", name: "Tequila", sort_order: 6 },
        { id: "vodka", category_id: "spirits", name: "Vodka", sort_order: 7 },
        { id: "whisky", category_id: "spirits", name: "Whisky", sort_order: 8 },
        { id: "flavoured", category_id: "spirits", name: "Flavoured Spirits & Aperitifs", sort_order: 9 },
      ],
    );

    const alcoholDepartments = categories.find((category) => category.slug === "alcohol")?.departments as
      | { subcategories?: ( { id: string; slug: string; name: string; parent_id: string | null; subcategories?: { name: string }[] } )[] }[]
      | undefined;
    const spirits = alcoholDepartments
      ?.flatMap((department) => department.subcategories ?? [])
      .find((category) => category.name === "Spirits");

    expect(spirits?.subcategories?.map((spirit) => spirit.name)).toEqual([
      "Brandy",
      "Cane Spirit",
      "Cognac",
      "Gin",
      "Rum",
      "Tequila",
      "Vodka",
      "Whisky",
      "Flavoured Spirits & Aperitifs",
    ]);
  });
});

describe("marketplace browse scopes", () => {
  const categories = marketBrowseCategories([
    { id: "food-parent", slug: "street-food-kotas", parent_id: null },
    { id: "kotas", slug: "kotas", parent_id: "food-parent" },
    { id: "slap-chips", slug: "slap-chips", parent_id: "food-parent" },
    { id: "dessert-root", slug: "desserts-ice-cream", parent_id: null },
    { id: "beer", slug: "beer-ciders", parent_id: null },
    { id: "spaza", slug: "spaza-shops", parent_id: null },
    { id: "drinks", slug: "drinks-snacks", parent_id: null },
    { id: "garden", slug: "garden-fresh", parent_id: null },
    { id: "frozen", slug: "frozen-treats", parent_id: null },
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
    expect(ids).toContain("garden");
    expect(ids).not.toContain("frozen");
    expect(ids).not.toContain("beer");
    expect(ids).not.toContain("food-parent");
    expect(ids).not.toContain("kotas");
    expect(ids).not.toContain("slap-chips");
    expect(ids).not.toContain("dessert-root");
  });

  it("keeps overlapping categories inside the service selected in Browse", () => {
    const ids = marketplaceCategoryIdsForSelection("drinks", categories, "food");

    expect(ids).toEqual(["drinks"]);
    expect(marketplaceServiceForCategory("food")?.id).toBe("food");
    expect(marketplaceServiceForCategory("alcohol")?.id).toBe("liquor");
  });
});

describe("marketplace product category matching", () => {
  const groceryShopWithBeer = {
    category: { id: "spaza", name: "Spaza Shop", parent_id: null },
    categories: [{ id: "spaza", name: "Spaza Shop", parent_id: null }],
    products: [{ name: "Castle Light Beer", menu_category: "Drinks" }],
  };

  it("includes a shop in Liquor when its product is alcohol despite its grocery category", () => {
    expect(vendorMatchesMarketplaceCategory(groceryShopWithBeer, ["Alcohol", "Liquor"], ["liquor"])).toBe(true);
    expect(productMatchesMarketplaceCategory(groceryShopWithBeer.products[0], ["Alcohol"])).toBe(true);
  });

  it("does not mistake an ordinary soft drink for alcohol", () => {
    expect(productMatchesMarketplaceCategory(
      { name: "Orange Soda", menu_category: "Drinks" },
      ["Alcohol", "Liquor"],
    )).toBe(false);
    expect(productMatchesMarketplaceCategory(
      { name: "Orange Soda", menu_category: "Drinks" },
      ["Drinks"],
    )).toBe(true);
  });
});
