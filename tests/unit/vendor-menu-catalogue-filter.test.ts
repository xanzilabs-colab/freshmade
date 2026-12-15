import { describe, expect, it } from "vitest";
import { filterVendorMenuCatalogueProducts } from "@/lib/vendor-menu-catalogue-filter";

const departments = [
  { id: "bakery", name: "Bakery" },
  { id: "liquor", name: "Liquor, Beer & Wine" },
];
const categories = [
  { id: "bread", department_id: "bakery", name: "Bread & Rolls" },
  { id: "spirits", department_id: "liquor", name: "Spirits" },
];
const products = [
  {
    id: "bread-1", name: "Albany White Bread", description: null, brand: "Albany", size_label: "700 g",
    barcode: "600123", external_id: "ALB-700", department_id: "bakery", category_id: "bread",
  },
  {
    id: "liquor-1", name: "Vodka", description: "Premium spirits", brand: "Brand B", size_label: "750 ml",
    barcode: "600987", external_id: "VOD-750", department_id: "liquor", category_id: "spirits",
  },
];

describe("vendor menu catalogue search", () => {
  it("searches product details, identifiers, departments, and categories across the catalogue", () => {
    expect(filterVendorMenuCatalogueProducts(products, "600987", "bakery", "bread", departments, categories).map((product) => product.id))
      .toEqual(["liquor-1"]);
    expect(filterVendorMenuCatalogueProducts(products, "liquor", "", "", departments, categories).map((product) => product.id))
      .toEqual(["liquor-1"]);
    expect(filterVendorMenuCatalogueProducts(products, "bread & rolls", "", "", departments, categories).map((product) => product.id))
      .toEqual(["bread-1"]);
  });

  it("keeps department and category browsing filters when search is empty", () => {
    expect(filterVendorMenuCatalogueProducts(products, "", "bakery", "bread", departments, categories).map((product) => product.id))
      .toEqual(["bread-1"]);
  });
});
