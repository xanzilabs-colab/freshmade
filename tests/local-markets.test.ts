import { describe, expect, it } from "vitest";
import { localMarketBundleLabel, localMarketOrderName } from "../src/lib/local-markets";
import { marketBrowseCategories } from "../src/lib/market-categories";
import { LocalMarketMenuSchema } from "../src/lib/vendor-menu-schema";

describe("local market bundle labels", () => {
  it("labels single produce items", () => {
    expect(localMarketBundleLabel({
      market_bundle_type: "single",
      market_bundle_value: null,
      market_bundle_unit: null,
    })).toBe("Single item");
  });

  it("keeps weight and counted bundle units visible", () => {
    expect(localMarketBundleLabel({
      market_bundle_type: "weight",
      market_bundle_value: 1.5,
      market_bundle_unit: "kg",
    })).toBe("1.5 kg");
    expect(localMarketOrderName("Tomatoes", {
      market_bundle_type: "count",
      market_bundle_value: 10,
      market_bundle_unit: "pieces",
    })).toBe("Tomatoes · 10 pieces");
  });
});

describe("LocalMarketMenuSchema", () => {
  const listing = {
    localMarketCategoryId: "e129fb57-56de-4d79-a632-e90bc49da6c4",
    priceCents: 2500,
    isAvailable: true,
    availableForDelivery: true,
    availableForCollection: true,
  };

  it("accepts valid weight and count bundles", () => {
    expect(LocalMarketMenuSchema.safeParse({
      ...listing,
      bundleType: "weight",
      bundleValue: 1.5,
      bundleUnit: "kg",
    }).success).toBe(true);
    expect(LocalMarketMenuSchema.safeParse({
      ...listing,
      bundleType: "count",
      bundleValue: 10,
      bundleUnit: "pieces",
    }).success).toBe(true);
  });

  it("rejects fractional counts and unavailable fulfilment methods", () => {
    expect(LocalMarketMenuSchema.safeParse({
      ...listing,
      bundleType: "count",
      bundleValue: 1.5,
      bundleUnit: "pieces",
    }).success).toBe(false);
    expect(LocalMarketMenuSchema.safeParse({
      ...listing,
      bundleType: "single",
      bundleValue: null,
      bundleUnit: null,
      availableForDelivery: false,
      availableForCollection: false,
    }).success).toBe(false);
  });
});

describe("Local Markets Browse categories", () => {
  it("builds fruit and vegetable groups with their produce choices", () => {
    const categories = marketBrowseCategories([
      { id: "local", slug: "local-markets", name: "Fresh from local markets", parent_id: null },
      { id: "vegetables", slug: "local-market-vegetables", name: "Vegetables", parent_id: "local" },
      { id: "tomatoes", slug: "local-market-tomatoes", name: "Tomatoes", parent_id: "vegetables" },
      { id: "fruit", slug: "local-market-fruit", name: "Fruit", parent_id: "local" },
      { id: "apples", slug: "local-market-apples", name: "Apples", parent_id: "fruit" },
    ]);
    const localMarkets = categories.find((category) => category.slug === "local-markets");

    expect(localMarkets?.name).toBe("Fresh from local markets");
    expect(localMarkets?.departments.map((department) => department.name)).toEqual(["Vegetables", "Fruit"]);
    expect(localMarkets?.departments[0].subcategories?.[0].name).toBe("Tomatoes");
    expect(new Set(localMarkets?.categoryIds)).toEqual(new Set(["local", "vegetables", "tomatoes", "fruit", "apples"]));
  });
});
