import { describe, expect, it } from "vitest";
import { isAlcoholicShopText } from "@/lib/shop/alcohol";
import { applyFilters } from "@/lib/shop/filters";
import { canListButcheryDepartment } from "@/lib/shop/taxonomy";
import { browseChildren } from "@/lib/shop/tree";
import type { Node } from "@/lib/shop/types";

describe("Shop browsing helpers", () => {
  it("removes empty nodes and skips single-choice taxonomy levels", () => {
    const nodes: Node[] = [
      { id: "empty", name: "Empty", productCount: 0, children: [] },
      {
        id: "only-department",
        name: "Wine",
        productCount: 3,
        children: [
          {
            id: "only-category",
            name: "Red Wine",
            productCount: 3,
            children: [
              { id: "red", name: "Red", productCount: 2, children: [] },
              { id: "white", name: "White", productCount: 1, children: [] },
            ],
          },
        ],
      },
    ];

    expect(browseChildren(nodes).map((node) => node.id)).toEqual(["red", "white"]);
  });

  it("applies OR within a filter and AND across filters", () => {
    const products = [
      { attributes: { state: "Fresh", prep: "Plain" } },
      { attributes: { state: "Frozen", prep: "Marinated" } },
      { attributes: { state: "Fresh", prep: "Marinated" } },
    ];

    expect(applyFilters(products, { state: ["Fresh", "Frozen"], prep: ["Plain"] })).toEqual([products[0]]);
  });

  it("limits Butchery departments to the vendor's selected toggles", () => {
    expect(canListButcheryDepartment(["red-meat"], "Beef")).toBe(true);
    expect(canListButcheryDepartment(["red-meat"], "Chicken")).toBe(false);
    expect(canListButcheryDepartment(["poultry"], "Chicken")).toBe(true);
  });

  it("recognizes liquor while excluding non-alcohol accessories", () => {
    expect(isAlcoholicShopText("Cognac")).toBe(true);
    expect(isAlcoholicShopText("Beer glasses")).toBe(false);
  });
});
