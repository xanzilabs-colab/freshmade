import { describe, expect, it } from "vitest";
import { applyCatalogueFieldSuggestions } from "@/lib/shop-catalogue-enrichment";

describe("Shop catalogue field suggestions", () => {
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
});
