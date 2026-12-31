import { describe, expect, it } from "vitest";
import {
  applyCatalogueFieldSuggestions,
  hasMissingCatalogueFields,
  selectCatalogueEnrichmentBatch,
} from "@/lib/shop-catalogue-enrichment";

describe("Shop catalogue field suggestions", () => {
  it("scans past complete products and selects at most 16 products needing enrichment", () => {
    const completeProduct = {
      name: "Complete product",
      brand: "Brand",
      sizeLabel: "500 g",
      department: "Pantry",
      category: "Rice",
      subcategory: "Long grain",
      attributes: { packaging: "Not specified" },
      attributeFields: [],
    };
    const products = [
      ...Array.from({ length: 20 }, (_, index) => ({ ...completeProduct, name: `Complete ${index}` })),
      ...Array.from({ length: 17 }, (_, index) => ({
        ...completeProduct,
        name: `Missing ${index}`,
        sizeLabel: null,
      })),
    ];

    const batch = selectCatalogueEnrichmentBatch(products);

    expect(batch.rows).toHaveLength(16);
    expect(batch.rows.map((product) => product.name)).toEqual(
      Array.from({ length: 16 }, (_, index) => `Missing ${index}`),
    );
    expect(batch.checked).toBe(36);
  });

  it("only treats missing attributes as eligible when they are relevant to the product", () => {
    const product = {
      name: "Complete product",
      brand: "Brand",
      sizeLabel: "500 g",
      department: "Pantry",
      category: "Rice",
      subcategory: "Long grain",
      attributes: { packaging: "Not specified" },
      attributeFields: [],
    };

    expect(hasMissingCatalogueFields(product)).toBe(false);
    expect(hasMissingCatalogueFields({
      ...product,
      attributeFields: [{ key: "packaging", label: "Packaging" }],
    })).toBe(true);
  });

  it("fills missing fields while keeping values supplied by the catalogue", () => {
    const [product] = applyCatalogueFieldSuggestions([{
      name: "Albany Superior White Bread 700g",
      brand: "User-supplied brand",
      sizeLabel: null,
      department: "Bakery",
      category: null,
      subcategory: null,
      externalId: "bread-1",
    }], [{
      index: 0,
      brand: "Albany",
      sizeLabel: "700 g",
      department: "Groceries",
      category: "Bread",
      subcategory: "White Bread",
    }]);

    expect(product).toMatchObject({
      name: "Albany Superior White Bread 700g",
      brand: "User-supplied brand",
      sizeLabel: "700 g",
      department: "Bakery",
      category: "Bread",
      subcategory: "White Bread",
      externalId: "bread-1",
    });
  });

  it("does not change products without a matching suggestion", () => {
    const product = {
      name: "Bread",
      brand: null,
      sizeLabel: null,
      department: null,
      category: null,
      subcategory: null,
    };
    expect(applyCatalogueFieldSuggestions([product], [])).toEqual([product]);
  });

  it("fills missing relevant attributes but preserves specified and irrelevant values", () => {
    const [product] = applyCatalogueFieldSuggestions([{
      name: "Sparkling wine 750ml",
      brand: "Example",
      sizeLabel: "750ml",
      department: "Liquor",
      category: "Wine",
      subcategory: "Sparkling",
      attributes: { packaging: "Not specified", pack: "6 pack", sweetness: "" },
      attributeFields: [
        { key: "packaging", label: "Packaging", options: ["Bottle", "Can", "Box"] },
        { key: "sweetness", label: "Sweetness", options: ["Dry", "Semi-sweet", "Sweet"] },
      ],
    }], [{
      index: 0,
      brand: null,
      sizeLabel: null,
      department: null,
      category: null,
      subcategory: null,
      attributes: { packaging: "Bottle", sweetness: null, pack: "Case" },
    }]);

    expect(product.attributes).toEqual({
      packaging: "Bottle",
      pack: "6 pack",
      sweetness: "",
    });
  });
});
