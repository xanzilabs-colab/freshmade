import { describe, expect, it } from "vitest";
import {
  canManageAdCampaigns,
  canManageLivestockMenu,
  canManageManualMenu,
  rankCatalogueDepartments,
  requiresDailyStockTracking,
  vendorMenuSetupStep,
} from "@/lib/vendor-menu-policy";

const departments = [
  { name: "Bakery", sort_order: 10 },
  { name: "Beverages, Juices & Cordials", sort_order: 20 },
  { name: "Coffee, Tea & Hot Drinks", sort_order: 25 },
  { name: "Dairy & Eggs", sort_order: 50 },
  { name: "Fresh Produce", sort_order: 30 },
  { name: "Liquor, Beer & Wine", sort_order: 110 },
  { name: "Maize", sort_order: 75 },
  { name: "Pantry & Dry Goods", sort_order: 70 },
  { name: "Snacks & Sweets", sort_order: 100 },
  { name: "Baby", sort_order: 140 },
  { name: "Live Poultry", sort_order: 130 },
];

describe("vendor menu policy", () => {
  it("allows manual menus for the selected food vendor categories only", () => {
    const manualCategories = [
      "shisanyama-braai",
      "street-food-kotas",
      "traditional-plates",
      "wings",
      "offal-walkaways",
      "bakeries-cafes",
      "desserts-ice-cream",
      "restaurants-fast-food",
      "local-markets",
    ];
    const catalogueCategories = [
      "livestock",
      "spaza-shops",
      "hubbly-products",
      "groceries-fresh-produce",
      "home-garden-nurseries",
      "liquor-stores",
    ];

    expect(manualCategories.every((slug) => canManageManualMenu([slug]))).toBe(true);
    expect(catalogueCategories.every((slug) => canManageManualMenu([slug]))).toBe(false);
    expect(manualCategories.every((slug) => canManageAdCampaigns([slug]))).toBe(true);
    expect(catalogueCategories.every((slug) => canManageAdCampaigns([slug]))).toBe(false);
    expect(canManageLivestockMenu(["livestock"])).toBe(true);
    expect(canManageManualMenu(["livestock"])).toBe(false);
    expect(canManageAdCampaigns(["livestock"])).toBe(false);
  });

  it("requires daily stock for Local Markets while keeping manual menu access", () => {
    expect(canManageManualMenu(["local-markets"])).toBe(true);
    expect(requiresDailyStockTracking(["local-markets"])).toBe(true);
    expect(requiresDailyStockTracking([], "gardens_local_market")).toBe(true);
    expect(requiresDailyStockTracking(["restaurants-fast-food"])).toBe(false);
    expect(requiresDailyStockTracking(["groceries-retail"])).toBe(true);
    expect(requiresDailyStockTracking(["livestock"])).toBe(true);
  });

  it("sends catalogue vendors straight to catalogue setup from the checklist", () => {
    expect(vendorMenuSetupStep(false, false)).toEqual({
      label: "Add a product from the catalogue",
      href: "/vendor/menu/catalogue",
    });
    expect(vendorMenuSetupStep(true, false)).toEqual({
      label: "Catalogue products added",
      href: "/vendor/menu",
    });
    expect(vendorMenuSetupStep(false, true)).toEqual({
      label: "Add a menu item with a photo",
      href: "/vendor/menu/new",
    });
    expect(vendorMenuSetupStep(false, false, true)).toEqual({
      label: "Add a live stock listing",
      href: "/vendor/menu/new",
    });
  });

  it("prioritizes departments that match assigned vendor categories", () => {
    expect(rankCatalogueDepartments(departments, ["spaza-shops"]).map((department) => department.name))
      .toEqual([
        "Pantry & Dry Goods",
        "Beverages, Juices & Cordials",
        "Coffee, Tea & Hot Drinks",
        "Maize",
        "Snacks & Sweets",
        "Bakery",
        "Fresh Produce",
        "Dairy & Eggs",
        "Baby",
        "Liquor, Beer & Wine",
        "Live Poultry",
      ]);
    expect(rankCatalogueDepartments(departments, ["groceries-fresh-produce"]).slice(0, 7).map((department) => department.name))
      .toEqual([
        "Fresh Produce",
        "Bakery",
        "Beverages, Juices & Cordials",
        "Coffee, Tea & Hot Drinks",
        "Dairy & Eggs",
        "Pantry & Dry Goods",
        "Maize",
      ]);
    expect(rankCatalogueDepartments(departments, ["livestock"])[0].name).toBe("Live Poultry");
    expect(rankCatalogueDepartments(departments, ["liquor-stores"])[0].name).toBe("Liquor, Beer & Wine");
  });
});
