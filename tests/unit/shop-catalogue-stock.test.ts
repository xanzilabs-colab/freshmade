import { describe, expect, it } from "vitest";
import { aggregateShopCatalogueStock } from "@/lib/shop-catalogue-stock";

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

});
