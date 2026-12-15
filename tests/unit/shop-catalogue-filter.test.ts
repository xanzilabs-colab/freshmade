import { describe, expect, it } from "vitest";
import { filterShopCatalogueProducts } from "@/lib/shop-catalogue-filter";

const departments = [
  { id: "bakery", name: "Bakery" },
  { id: "drinks", name: "Beverages, Juices & Cordials" },
];
const categories = [
  { id: "bread", department_id: "bakery", name: "Bread, Rolls & Wraps" },
  { id: "juice", department_id: "drinks", name: "Fresh Juice" },
];
const products = [
  {
    id: "1", name: "Albany Brown Bread", description: null, brand: "Albany", size_label: "700g",
    barcode: null, external_id: null, source_url: null, department_id: "bakery", category_id: "bread",
  },
  {
    id: "2", name: "Orange Juice", description: null, brand: "Fresh", size_label: "1L",
    barcode: null, external_id: null, source_url: null, department_id: "drinks", category_id: "juice",
  },
];

describe("shop catalogue product filters", () => {
  it("searches department and category names as well as product details", () => {
    expect(filterShopCatalogueProducts(products, "bakery", "", "", departments, categories).map((product) => product.id))
      .toEqual(["1"]);
    expect(filterShopCatalogueProducts(products, "wraps", "", "", departments, categories).map((product) => product.id))
      .toEqual(["1"]);
  });

  it("combines department, category, and text filters", () => {
    expect(filterShopCatalogueProducts(products, "bread", "drinks", "", departments, categories)).toEqual([]);
    expect(filterShopCatalogueProducts(products, "", "bakery", "bread", departments, categories).map((product) => product.id))
      .toEqual(["1"]);
  });
});
