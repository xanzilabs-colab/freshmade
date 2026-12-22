import { describe, expect, it } from "vitest";
import { filterExistingCatalogueRows, normalizeCatalogueImport, parseCatalogueJson } from "@/lib/shop-catalogue-import";

describe("Shop catalogue JSON import", () => {
  it("normalizes the reference Checkers product structure", () => {
    const [product] = normalizeCatalogueImport([{
      name: "Albany Superior White Bread 700g",
      url: "https://www.checkers.co.za/product/albany-superior-white-bread-700g-10136301EA",
      price: "R18.99",
      id: "10136301EA",
    }]);
    expect(product).toMatchObject({
      name: "Albany Superior White Bread 700g",
      externalId: "10136301EA",
      sourceUrl: "https://www.checkers.co.za/product/albany-superior-white-bread-700g-10136301EA",
      priceCents: 1_899,
    });
  });

  it("accepts wrapped and nested catalogue structures", () => {
    const [product] = normalizeCatalogueImport({
      catalogue: {
        products: [{
          product_name: "Coca-Cola Original",
          brand_name: "Coca-Cola",
          pack_size: "2 L",
          amount: "R24.99",
          image_url: "https://example.test/coke.jpg",
          department: { name: "Beverages, Juices & Cordials" },
          category: { name: "Soft Drinks" },
        }],
      },
    });
    expect(product).toMatchObject({
      name: "Coca-Cola Original",
      brand: "Coca-Cola",
      sizeLabel: "2 L",
      priceCents: 2_499,
      imagePath: "https://example.test/coke.jpg",
      department: "Beverages, Juices & Cordials",
      category: "Soft Drinks",
    });
  });

  it("deduplicates products in one import", () => {
    const rows = normalizeCatalogueImport([
      { name: "White bread", price: "R20", id: "bread-1" },
      { name: "White bread duplicate", price: "R21", id: "bread-1" },
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: "White bread duplicate", priceCents: 2_100 });
  });

  it("flattens department and category hierarchy objects", () => {
    const rows = normalizeCatalogueImport({
      departments: [{
        name: "Bakery",
        categories: [{
          name: "Bread, Rolls, Wraps & Bagels",
          products: [{ name: "Sasko Brown Bread", price: "R18.99" }],
        }],
      }],
    });
    expect(rows[0]).toMatchObject({
      name: "Sasko Brown Bread",
      department: "Bakery",
      category: "Bread, Rolls, Wraps & Bagels",
      priceCents: 1_899,
    });
  });

  it("supports explicit cents and common JSON field aliases", () => {
    const [product] = normalizeCatalogueImport({
      items: [{
        title: "Sasko Brown Bread",
        manufacturer: "Sasko",
        volume: "700 g",
        price_cents: 1899,
        ean: "600123",
        photo: "/images/bread.webp",
        aisle: "Bakery",
        subcategory: "Bread, Rolls, Wraps & Bagels",
      }],
    });
    expect(product).toMatchObject({
      name: "Sasko Brown Bread",
      brand: "Sasko",
      sizeLabel: "700 g",
      priceCents: 1_899,
      barcode: "600123",
      imagePath: "/images/bread.webp",
      department: "Bakery",
      category: "Bread, Rolls, Wraps & Bagels",
    });

  });

  it("repairs an accidental and separator between JSON objects", () => {
    const parsed = parseCatalogueJson(`[
      {"name":"White bread","price":"R18.99","id":"bread-1"},and
      {"name":"Brown bread","price":"R18.99","id":"bread-2"}
    ]`);
    expect(normalizeCatalogueImport(parsed)).toHaveLength(2);
  });

  it("uses image-like URL fields as product images without replacing product-page URLs", () => {
    const [pageProduct, imageProduct] = normalizeCatalogueImport([
      {
        name: "White bread",
        url: "https://www.checkers.co.za/product/white-bread",
        price: "R18.99",
      },
      {
        name: "Brown bread",
        url: "https://cdn.example.test/brown-bread.webp?width=600",
        price: "R18.99",
      },
    ]);
    expect(pageProduct).toMatchObject({
      sourceUrl: "https://www.checkers.co.za/product/white-bread",
      imagePath: null,
    });
    expect(imageProduct).toMatchObject({
      sourceUrl: "https://cdn.example.test/brown-bread.webp?width=600",
      imagePath: "https://cdn.example.test/brown-bread.webp?width=600",
    });
  });

  it("skips rows already present in the catalogue before AI enrichment", () => {
    const rows = normalizeCatalogueImport([
      { name: "White bread", brand: "Albany", size: "700g", price: "R18.99", id: "bread-1" },
      { name: "Brown bread", brand: "Albany", size: "700g", price: "R19.99", id: "bread-2" },
    ]);
    const result = filterExistingCatalogueRows(rows, [{
      name: "White bread",
      brand: "Albany",
      size_label: "700g",
      barcode: null,
      external_id: "bread-1",
    }]);
    expect(result.skippedCount).toBe(1);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].name).toBe("Brown bread");
  });
});
