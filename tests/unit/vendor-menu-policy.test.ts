import { describe, expect, it } from "vitest";
import {
  canLookupProductBarcodes,
  canManageAdCampaigns,
  canManageLivestockMenu,
  canManageManualMenu,
  rankCatalogueDepartments,
  requiresDailyStockTracking,
  vendorMenuSetupStep,
} from "@/lib/vendor-menu-policy";

const departments = [
  { name: "Bakery", sort_order: 10 },
  { name: "Drinks & Juices", sort_order: 20 },
  { name: "Coffee, Tea & Hot Drinks", sort_order: 25 },
  { name: "Dairy & Eggs", sort_order: 50 },
  { name: "Fresh Produce", sort_order: 30 },
  { name: "Wine, Beer & Spirits (18+)", sort_order: 110 },
  { name: "Vapes & Nicotine (18+)", sort_order: 120 },
  { name: "Pantry", sort_order: 70 },
  { name: "Snacks & Sweets", sort_order: 100 },
  { name: "Baby & Mom", sort_order: 140 },
  { name: "Meat & Poultry", sort_order: 130 },
  { name: "Frozen", sort_order: 150 },
  { name: "Cleaning & Household", sort_order: 160 },
  { name: "Personal Care", sort_order: 170 },
  { name: "Fish & Seafood", sort_order: 180 },
  { name: "Garden & Pool", sort_order: 190 },
  { name: "Pet Supplies", sort_order: 200 },
];

describe("vendor menu policy", () => {
  it("enables barcode lookup for electronics and manual food listing categories", () => {
    expect(canLookupProductBarcodes(["electronics-accessories"])).toBe(true);
    expect(canLookupProductBarcodes(["bakeries-cafes"])).toBe(true);
    expect(canLookupProductBarcodes(["butcheries"])).toBe(true);
    expect(canLookupProductBarcodes(["groceries-fresh-produce"])).toBe(false);
    expect(canLookupProductBarcodes(["local-markets"])).toBe(false);
    expect(canLookupProductBarcodes(["livestock"])).toBe(false);
  });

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
        "Pantry",
        "Drinks & Juices",
        "Coffee, Tea & Hot Drinks",
        "Snacks & Sweets",
        "Bakery",
        "Fresh Produce",
        "Dairy & Eggs",
        "Cleaning & Household",
        "Personal Care",
        "Baby & Mom",
        "Meat & Poultry",
        "Wine, Beer & Spirits (18+)",
        "Vapes & Nicotine (18+)",
        "Frozen",
        "Fish & Seafood",
        "Garden & Pool",
        "Pet Supplies",
      ]);
    expect(rankCatalogueDepartments(departments, ["groceries-fresh-produce"]).slice(0, 7).map((department) => department.name))
      .toEqual([
        "Fresh Produce",
        "Bakery",
        "Drinks & Juices",
        "Coffee, Tea & Hot Drinks",
        "Dairy & Eggs",
        "Pantry",
        "Meat & Poultry",
      ]);
    expect(rankCatalogueDepartments(departments, ["livestock"])[0].name).toBe("Meat & Poultry");
    expect(rankCatalogueDepartments(departments, ["liquor-stores"])[0].name).toBe("Wine, Beer & Spirits (18+)");
    expect(rankCatalogueDepartments(departments, ["hubbly-products"])[0].name).toBe("Vapes & Nicotine (18+)");
  });
});
