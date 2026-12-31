import { describe, expect, it } from "vitest";
import { isHubblyBrowseProduct, productMatchesBrowseDepartment } from "@/lib/market-product-taxonomy";

describe("Browse product taxonomy filters", () => {
  const product = {
    id: "menu-product",
    name: "Orange soda",
    menu_category: "Drinks",
    catalogue_department_id: "drinks-department",
    catalogue_department_name: "Drinks & Juices",
    catalogue_category_id: "soda-category",
    catalogue_category_name: "Carbonated Drinks",
    catalogue_subcategory_id: "orange-soda-subcategory",
    catalogue_subcategory_name: "Orange Soda",
    local_market_category_id: null,
    local_market_category_name: null,
    local_market_parent_category_id: null,
    local_market_parent_category_name: null,
  };

  it("matches a selected subcategory by its ID, not only by product text", () => {
    expect(productMatchesBrowseDepartment(product, {
      id: "orange-soda-subcategory",
      name: "Soft Drinks",
    })).toBe(true);
  });

  it("keeps department and category ID matching intact", () => {
    expect(productMatchesBrowseDepartment(product, {
      id: "drinks-department",
      name: "Other",
    })).toBe(true);
    expect(productMatchesBrowseDepartment(product, {
      id: "soda-category",
      name: "Other",
    })).toBe(true);
  });

  it("keeps Hubbly taxonomy out of Liquor even when its product name sounds alcoholic", () => {
    const hubblyProduct = {
      ...product,
      name: "Rum flavoured hookah mix",
      catalogue_department_id: "vapes-department",
      catalogue_department_name: "Vapes & Nicotine (18+)",
      catalogue_category_id: "hubbly-category",
      catalogue_category_name: "Hubbly & Smoking Accessories",
      catalogue_subcategory_id: "hookah-subcategory",
      catalogue_subcategory_name: "Hookah & Accessories",
    };

    expect(isHubblyBrowseProduct(hubblyProduct)).toBe(true);
    expect(productMatchesBrowseDepartment(hubblyProduct, {
      id: "liquor-department",
      name: "Wine, Beer & Spirits (18+)",
    })).toBe(false);
    expect(productMatchesBrowseDepartment(hubblyProduct, {
      id: "hookah-subcategory",
      name: "Wine & Spirits",
    })).toBe(false);
  });

  it("recognizes the Hubbly and smoking accessory subcategory names in browse filters", () => {
    for (const subcategoryName of [
      "Hubbly",
      "Coals",
      "Flavours",
      "Mouth Pieces",
      "Strings",
      "Heat Management",
      "Bowls",
      "Tongs",
      "Vases",
      "Foils",
      "Starter Devices",
    ]) {
      const hubblyProduct = {
        ...product,
        name: "Hubbly accessory",
        catalogue_department_name: "Vapes & Nicotine (18+)",
        catalogue_category_name: "Hubbly & Smoking Accessories",
        catalogue_subcategory_name: subcategoryName,
      };
      expect(isHubblyBrowseProduct(hubblyProduct)).toBe(true);
    }
  });

  it("keeps Radler in the Beer subcategory taxonomy", () => {
    const radlerProduct = {
      ...product,
      name: "Flying Fish Citrus Radler",
      catalogue_department_name: "Wine, Beer & Spirits (18+)",
      catalogue_category_name: "Beer",
      catalogue_subcategory_name: "Radler",
    };
    expect(productMatchesBrowseDepartment(radlerProduct, {
      id: "radler-subcategory",
      name: "Radler",
    })).toBe(true);
  });
});
