import { describe, expect, it } from "vitest";
import { aggregateShopCatalogueStock, withVendorMenuSubcategory } from "@/lib/shop-catalogue-stock";

const product = {
  id: "catalogue-1",
  name: "Rice",
  brand: "Brand",
  size_label: "2kg",
  barcode: "123",
  price_cents: 500,
  image_path: null,
  department_id: "groceries",
  category_id: null,
};

describe("aggregateShopCatalogueStock", () => {
  it("combines all positive-stock listings and excludes out-of-stock vendors", () => {
    const results = aggregateShopCatalogueStock([
      { product, vendorId: "vendor-1", menuProductId: "menu-1", stockCount: 8, orderCount: 4 },
      { product: { ...product, id: "catalogue-duplicate" }, vendorId: "vendor-2", menuProductId: "menu-2", stockCount: 3, orderCount: 5 },
      { product, vendorId: "vendor-3", menuProductId: "menu-3", stockCount: 2 },
      { product, vendorId: "vendor-4", menuProductId: "menu-4", stockCount: 0 },
    ]);

    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      product,
      vendorId: "vendor-1",
      menuProductId: "menu-1",
      combinedStock: 13,
      orderCount: 9,
      partnerCount: 3,
    });
  });

  it("uses normalized name, brand, and size when products have no barcode", () => {
    const noBarcode = { ...product, barcode: null };
    const results = aggregateShopCatalogueStock([
      { product: noBarcode, vendorId: "vendor-1", menuProductId: "menu-1", stockCount: 4 },
      {
        product: { ...noBarcode, id: "catalogue-2", name: " rice ", brand: " BRAND ", size_label: "2KG" },
        vendorId: "vendor-2",
        menuProductId: "menu-2",
        stockCount: 5,
      },
    ]);

    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ combinedStock: 9, partnerCount: 2 });
  });

  it("uses the vendor menu subcategory and its parent category for Browse filtering", () => {
    const catalogueProduct = {
      ...product,
      department_id: "old-department",
      category_id: "old-category",
      subcategory_id: null,
    };
    const menuSubcategory = { id: "menu-subcategory", category_id: "menu-category" };
    const menuCategory = { id: "menu-category", department_id: "menu-department" };

    expect(withVendorMenuSubcategory(
      catalogueProduct,
      menuSubcategory.id,
      new Map([[menuSubcategory.id, menuSubcategory]]),
      new Map([[menuCategory.id, menuCategory]]),
    )).toMatchObject({
      department_id: "menu-department",
      category_id: "menu-category",
      subcategory_id: "menu-subcategory",
    });
  });

  it("keeps an identical catalogue item separate when vendors assign different taxonomy", () => {
    const results = aggregateShopCatalogueStock([
      {
        product: { ...product, category_id: "category-a", subcategory_id: "subcategory-a" },
        vendorId: "vendor-a",
        menuProductId: "menu-a",
        stockCount: 4,
      },
      {
        product: { ...product, category_id: "category-b", subcategory_id: "subcategory-b" },
        vendorId: "vendor-b",
        menuProductId: "menu-b",
        stockCount: 6,
      },
    ]);

    expect(results).toHaveLength(2);
    expect(results.map(({ product: item }) => item.subcategory_id)).toEqual(["subcategory-a", "subcategory-b"]);
  });
});
