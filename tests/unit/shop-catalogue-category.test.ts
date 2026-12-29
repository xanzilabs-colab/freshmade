import { describe, expect, it } from "vitest";
import { matchesShopCatalogueCategory } from "@/lib/shop-catalogue-category";

describe("matchesShopCatalogueCategory", () => {
  it("matches Motor Care and its subcategories without mixing their aisles", () => {
    const cleaning = { name: "Motorcycle Wash", departmentName: "Motor Care", categoryName: "Cleaning" };
    const maintenance = { name: "Engine Oil", departmentName: "Motor Care", categoryName: "Maintenance" };
    const accessories = { name: "Handlebar Mirror", departmentName: "Motor Care", categoryName: "Accessories" };

    expect(matchesShopCatalogueCategory(cleaning, "Motor Care")).toBe(true);
    expect(matchesShopCatalogueCategory(cleaning, "Cleaning")).toBe(true);
    expect(matchesShopCatalogueCategory(maintenance, "Cleaning")).toBe(false);
    expect(matchesShopCatalogueCategory(maintenance, "Maintenance")).toBe(true);
    expect(matchesShopCatalogueCategory(accessories, "Accessories")).toBe(true);
  });

  it("filters a liquor department down to the selected Beer subcategory", () => {
    const beer = { name: "Castle Lager", departmentName: "Wine, Beer & Spirits (18+)", categoryName: "Beer", subcategoryName: "Lager" };
    const wine = { name: "Chenin Blanc", departmentName: "Wine, Beer & Spirits (18+)", categoryName: "Wine", subcategoryName: "White Wine" };
    const liquorDepartment = { name: "", departmentName: beer.departmentName, categoryName: null };

    expect(matchesShopCatalogueCategory(liquorDepartment, "Liquor (18+)")).toBe(true);
    expect(matchesShopCatalogueCategory(beer, "Beer")).toBe(true);
    expect(matchesShopCatalogueCategory(wine, "Beer")).toBe(false);
    expect(matchesShopCatalogueCategory(beer, "Lager")).toBe(true);
    expect(matchesShopCatalogueCategory(beer, "Liquor (18+)")).toBe(true);
    expect(matchesShopCatalogueCategory(wine, "Liquor (18+)")).toBe(true);
    expect(matchesShopCatalogueCategory(beer, "Groceries")).toBe(false);
    expect(matchesShopCatalogueCategory(beer, "Drinks")).toBe(false);
  });

  it("uses the main catalogue classification instead of inferring Drinks from product names", () => {
    expect(matchesShopCatalogueCategory({
      name: "Coca-Cola 500 ml",
      departmentName: "Other",
      categoryName: null,
    }, "Drinks")).toBe(false);
    expect(matchesShopCatalogueCategory({
      name: "Water",
      departmentName: "Drinks & Juices",
      categoryName: "Bottled Water",
    }, "Drinks")).toBe(true);
  });

  it("includes configured grocery departments instead of guessing from product names", () => {
    const pantry = { name: "Tomato sauce", departmentName: "Pantry", categoryName: "Sauces" };
    const dairy = { name: "Full cream milk", departmentName: "Dairy & Eggs", categoryName: "Milk" };
    const liquor = { name: "Red wine", departmentName: "Wine, Beer & Spirits (18+)", categoryName: "Wine" };

    expect(matchesShopCatalogueCategory(pantry, "Groceries")).toBe(true);
    expect(matchesShopCatalogueCategory(dairy, "Groceries")).toBe(true);
    expect(matchesShopCatalogueCategory(liquor, "Groceries")).toBe(false);
    expect(matchesShopCatalogueCategory(liquor, "Liquor (18+)")).toBe(true);
  });

  it("matches the canonical vapes department to Hubbly instead of Groceries", () => {
    const hubblyProduct = {
      name: "Shisha tobacco",
      departmentName: "Vapes & Nicotine (18+)",
      categoryName: "Hubbly",
    };

    expect(matchesShopCatalogueCategory(hubblyProduct, "Hubbly")).toBe(true);
    expect(matchesShopCatalogueCategory(hubblyProduct, "Groceries")).toBe(false);
  });

  it("keeps alcohol products out of groceries without classifying barware as liquor", () => {
    const miscategorizedBeer = { name: "Castle Lager", departmentName: "Pantry", categoryName: "Drinks" };
    const wineGlasses = { name: "Wine Glasses Set", departmentName: "Homeware", categoryName: "Wine Glasses" };

    expect(matchesShopCatalogueCategory(miscategorizedBeer, "Groceries")).toBe(false);
    expect(matchesShopCatalogueCategory(miscategorizedBeer, "Liquor (18+)")).toBe(true);
    expect(matchesShopCatalogueCategory(wineGlasses, "Liquor (18+)")).toBe(false);
  });

  it("allows all products in a selected department and keeps food categories out of Shop", () => {
    const produce = { name: "Tomatoes", departmentName: "Fresh Produce", categoryName: "Vegetables" };
    const kota = { name: "Kota", departmentName: "Food", categoryName: "Street food" };

    expect(matchesShopCatalogueCategory(produce, "Fresh Produce")).toBe(true);
    expect(matchesShopCatalogueCategory(kota, "Food")).toBe(false);
    expect(matchesShopCatalogueCategory(kota, "All items")).toBe(true);
  });

  it("uses the renamed fresh-market label for produce", () => {
    const produce = { name: "Tomatoes", departmentName: "Fresh Produce", categoryName: "Vegetables" };
    const groceries = { name: "Tomato sauce", departmentName: "Pantry & Dry Goods", categoryName: "Sauces" };

    expect(matchesShopCatalogueCategory(produce, "Fresh from local markets")).toBe(true);
    expect(matchesShopCatalogueCategory(groceries, "Fresh from local markets")).toBe(false);
  });

  it("keeps explicitly tagged butcher listings in the Butchery group", () => {
    expect(matchesShopCatalogueCategory({
      name: "Beef mince",
      departmentName: null,
      categoryName: null,
      isButchery: true,
    }, "Butchery")).toBe(true);
  });

  it("keeps maize meal in Maize rather than imported bakery and bread categories", () => {
    const maize = {
      name: "White maize meal 5kg",
      departmentName: "Bakery",
      categoryName: "Bread, Rolls, Wraps & Bagels",
    };

    expect(matchesShopCatalogueCategory(maize, "Maize")).toBe(true);
    expect(matchesShopCatalogueCategory(maize, "Bread")).toBe(false);
    expect(matchesShopCatalogueCategory(maize, "Bakery")).toBe(false);
  });

  it("only includes explicitly live-stock products and excludes butcher poultry", () => {
    const liveChicken = {
      name: "Live chicken",
      departmentName: "Live Poultry",
      categoryName: "Live Chickens",
    };
    const butcherPoultry = {
      name: "Whole chicken",
      departmentName: "Meat & Poultry",
      categoryName: "Poultry",
    };

    expect(matchesShopCatalogueCategory(liveChicken, "Live Stock")).toBe(true);
    expect(matchesShopCatalogueCategory(butcherPoultry, "Live Stock")).toBe(false);
  });

  it("does not mistake actual bread for maize", () => {
    const bread = {
      name: "White bread loaf",
      departmentName: "Bakery",
      categoryName: "Bread, Rolls, Wraps & Bagels",
    };

    expect(matchesShopCatalogueCategory(bread, "Bread")).toBe(true);
    expect(matchesShopCatalogueCategory(bread, "Maize")).toBe(false);
  });
});
