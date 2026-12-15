import { describe, expect, it } from "vitest";
import { canManageManualMenu, rankCatalogueDepartments } from "@/lib/vendor-menu-policy";

const departments = [
  { name: "Bakery", sort_order: 10 },
  { name: "Fresh Produce", sort_order: 30 },
  { name: "Liquor, Beer & Wine", sort_order: 110 },
  { name: "Pantry & Dry Goods", sort_order: 70 },
  { name: "Live Poultry", sort_order: 130 },
];

describe("vendor menu policy", () => {
  it("allows manual menus only for the selected food vendor categories", () => {
    expect(canManageManualMenu(["street-food-kotas"])).toBe(true);
    expect(canManageManualMenu(["burgers-fast-food-mains", "restaurants-fast-food"])).toBe(true);
    expect(canManageManualMenu(["groceries-fresh-produce", "spaza-shops"])).toBe(false);
    expect(canManageManualMenu(["hubbly-products"])).toBe(false);
  });

  it("prioritizes departments that match assigned vendor categories", () => {
    expect(rankCatalogueDepartments(departments, ["spaza-shops"]).map((department) => department.name))
      .toEqual(["Pantry & Dry Goods", "Bakery", "Fresh Produce", "Liquor, Beer & Wine", "Live Poultry"]);
    expect(rankCatalogueDepartments(departments, ["livestock"])[0].name).toBe("Live Poultry");
    expect(rankCatalogueDepartments(departments, ["liquor-stores"])[0].name).toBe("Liquor, Beer & Wine");
  });
});
