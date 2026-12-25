import { describe, expect, it } from "vitest";
import {
  isMissingShopCatalogueProductSubcategoryColumn,
  isMissingShopCatalogueSubcategoriesTable,
  isMissingVendorMenuProductSubcategoryColumn,
} from "@/lib/shop-catalogue-schema";

describe("Shop catalogue schema compatibility", () => {
  it("recognizes only a missing subcategory table as an optional hierarchy", () => {
    expect(isMissingShopCatalogueSubcategoriesTable({
      code: "PGRST205",
      message: "Could not find the table 'public.shop_catalogue_subcategories' in the schema cache",
    })).toBe(true);
    expect(isMissingShopCatalogueSubcategoriesTable({
      code: "PGRST205",
      message: "Could not find the table 'public.shop_catalogue_categories' in the schema cache",
    })).toBe(false);
  });

  it("recognizes a missing product subcategory column for legacy catalogue schemas", () => {
    expect(isMissingShopCatalogueProductSubcategoryColumn({
      code: "42703",
      message: "column shop_catalogue_products.subcategory_id does not exist",
    })).toBe(true);
    expect(isMissingShopCatalogueProductSubcategoryColumn({
      code: "42703",
      message: "column shop_catalogue_products.category_id does not exist",
    })).toBe(false);
  });

  it("recognizes a missing vendor menu subcategory column without conflating catalogue products", () => {
    expect(isMissingVendorMenuProductSubcategoryColumn({
      code: "PGRST204",
      message: "Could not find the 'subcategory_id' column of 'products' in the schema cache",
    })).toBe(true);
    expect(isMissingVendorMenuProductSubcategoryColumn({
      code: "PGRST204",
      message: "Could not find the 'subcategory_id' column of 'shop_catalogue_products' in the schema cache",
    })).toBe(false);
  });
});
