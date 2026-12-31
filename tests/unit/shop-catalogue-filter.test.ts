import { describe, expect, it } from "vitest";
import {
  filterShopCatalogueProducts,
  getCatalogueProductIdsForBrandRemoval,
  getUniqueCatalogueBrands,
  sortShopCatalogueProducts,
} from "@/lib/shop-catalogue-filter";

const departments = [
  { id: "bakery", name: "Bakery" },
  { id: "drinks", name: "Beverages, Juices & Cordials" },
];
const categories = [
  { id: "bread", department_id: "bakery", name: "Bread, Rolls & Wraps" },
  { id: "juice", department_id: "drinks", name: "Fresh Juice" },
];
const subcategories = [
  { id: "brown-bread", category_id: "bread", name: "Brown Bread" },
  { id: "orange-juice", category_id: "juice", name: "Orange Juice" },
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

  it("filters products using category hierarchy when department is missing and searches subcategory names", () => {
    const productWithoutDepartment = { ...products[0], department_id: null, subcategory_id: "brown-bread" };
    expect(filterShopCatalogueProducts(
      [productWithoutDepartment],
      "brown bread",
      "bakery",
      "",
      departments,
      categories,
      subcategories,
    ).map((product) => product.id)).toEqual(["1"]);
  });

  it("sorts products by price and name without mutating the input", () => {
    const sortableProducts = [
      { ...products[0], price_cents: 2200 },
      { ...products[1], price_cents: 1500 },
    ];

    expect(sortShopCatalogueProducts(sortableProducts, "price-asc", departments, categories).map((product) => product.id))
      .toEqual(["2", "1"]);
    expect(sortShopCatalogueProducts(sortableProducts, "name-desc", departments, categories).map((product) => product.id))
      .toEqual(["2", "1"]);
    expect(sortableProducts.map((product) => product.id)).toEqual(["1", "2"]);
  });

  it("puts products missing subcategories first while preserving the selected sort within each group", () => {
    const sortableProducts = [
      { ...products[0], id: "assigned-pricy", subcategory_id: "brown-bread", price_cents: 3000 },
      { ...products[1], id: "missing-cheap", subcategory_id: null, price_cents: 500 },
      { ...products[1], id: "assigned-cheap", subcategory_id: "orange-juice", price_cents: 1000 },
      { ...products[0], id: "missing-pricy", subcategory_id: undefined, price_cents: 2000 },
    ];

    expect(sortShopCatalogueProducts(sortableProducts, "price-asc", departments, categories).map((product) => product.id))
      .toEqual(["missing-cheap", "missing-pricy", "assigned-cheap", "assigned-pricy"]);
  });

  it("lists unique non-empty brands and removes products according to the selected brand mode", () => {
    const products = [
      { id: "1", brand: "Albany" },
      { id: "2", brand: "Albany" },
      { id: "3", brand: "Fresh" },
      { id: "4", brand: null },
      { id: "5", brand: " " },
    ];

    expect(getUniqueCatalogueBrands(products)).toEqual(["Albany", "Fresh"]);
    expect(getCatalogueProductIdsForBrandRemoval(products, ["Albany"], "selected")).toEqual(["1", "2"]);
    expect(getCatalogueProductIdsForBrandRemoval(products, ["Albany"], "unselected")).toEqual(["3", "4", "5"]);
  });
});
