import { describe, expect, it } from "vitest";
import {
  appendAutomaticMenuOptionGroups,
  buildAutomaticMenuOptionGroups,
  buildAutomaticMenuRecommendations,
  buildSimilarMenuProducts,
  isAlcoholicProduct,
} from "@/lib/automatic-menu-options";
import type { ProductOptionGroup } from "@/lib/product-options";

type MenuAddon = Parameters<typeof buildAutomaticMenuOptionGroups>[1][number];

function item(id: string, menu_category: string | null, overrides: Partial<MenuAddon> = {}): MenuAddon {
  return {
    id,
    name: id,
    menu_category,
    price_cents: 1500,
    is_available: true,
    track_stock: false,
    stock_count: null,
    ...overrides,
  };
}

describe("buildAutomaticMenuOptionGroups", () => {
  it("adds up to six available drinks and keeps automatic sides out of option groups", () => {
    const menu = [
      item("main", "Burgers"),
      item("cola", "Drinks"),
      ...Array.from({ length: 8 }, (_, index) => item(`drink-${index}`, "Soft Drinks")),
      ...Array.from({ length: 8 }, (_, index) => item(`side-${index}`, "Sides")),
      item("beer", "Alcohol"),
      item("lager", "Drinks", { name: "Lager Beer" }),
      item("unavailable", "Drinks", { is_available: false }),
      item("out-of-stock", "Sides", { track_stock: true, stock_count: 0 }),
    ];

    const groups = buildAutomaticMenuOptionGroups("main", menu);

    expect(groups.map((group) => group.name)).toEqual(["Drinks"]);
    expect(groups.map((group) => group.product_options.length)).toEqual([6]);
    expect(groups.every((group) => !group.is_required && group.selection_type === "multiple" && group.max_selections === 6)).toBe(true);
    expect(groups[0].product_options[0]).toMatchObject({
      id: "auto-menu:main:drinks:cola",
      price_delta_cents: 1500,
    });
    const optionNames = groups.flatMap((group) => group.product_options.map((option) => option.name));
    expect(optionNames).not.toContain("beer");
    expect(optionNames).not.toContain("Lager Beer");
    expect(optionNames).not.toContain("side-0");
  });

  it("returns no groups when the vendor has no eligible drinks or sides", () => {
    expect(buildAutomaticMenuOptionGroups("main", [
      item("main", "Mains"),
      item("unavailable", "Drinks", { is_available: false }),
      item("out-of-stock", "Sides", { track_stock: true, stock_count: 0 }),
    ])).toEqual([]);
  });

  it.each([
    ["Drinks", "Cooldrink"],
    ["Cold Drinks", "Cola"],
    ["Other", "Cooldrink"],
    ["Other", "Coca-Cola 500ml"],
    ["Desserts", "Chocolate Ice Cream"],
    ["Frozen Treats", "Vanilla Cone"],
    ["Other", "Strawberry Milkshake"],
  ])("does not add automatic options to %s / %s", (category, name) => {
    const menu = [
      item("target", category, { name }),
      item("cola", "Soft Drinks"),
      item("chips", "Sides"),
    ];

    expect(buildAutomaticMenuOptionGroups("target", menu)).toEqual([]);
  });

  it("does not offer ice cream, alcoholic drinks, or sides as automatic option extras", () => {
    const groups = buildAutomaticMenuOptionGroups("burger", [
      item("burger", "Mains"),
      item("ice-cream", "Desserts", { name: "Vanilla Ice Cream" }),
      item("beer", "Drinks", { name: "Local Beer" }),
      item("chips", "Sides"),
      item("cola", "Drinks", { name: "Cola" }),
    ]);

    const optionNames = groups.flatMap((group) => group.product_options.map((option) => option.name));
    expect(optionNames).toEqual(["Cola"]);
  });
});

describe("automatic side recommendations", () => {
  it("returns only available side products with images and no required choices", () => {
    const recommendations = buildAutomaticMenuRecommendations("burger", [
      item("burger", "Mains"),
      item("chips", "Sides", {
        product_images: [{ path: "chips.webp", sort_order: 0 }],
        available_for_delivery: true,
        available_for_collection: true,
      }),
      item("salad", "Side dishes", {
        product_images: [{ path: "salad.webp", sort_order: 0 }],
        product_option_groups: [{ is_required: true }],
      }),
      item("wings", "Extras", {
        product_images: [{ path: "wings.webp", sort_order: 0 }],
        available_for_delivery: true,
      }),
      item("no-image", "Sides"),
      item("out-of-stock", "Sides", {
        track_stock: true,
        stock_count: 0,
        product_images: [{ path: "sold-out.webp", sort_order: 0 }],
      }),
      item("cola", "Drinks", { product_images: [{ path: "cola.webp", sort_order: 0 }] }),
    ]);

    expect(recommendations).toEqual([
      {
        id: "chips",
        name: "chips",
        price_cents: 1500,
        image_path: "chips.webp",
        available_for_delivery: true,
        available_for_collection: true,
      },
      {
        id: "wings",
        name: "wings",
        price_cents: 1500,
        image_path: "wings.webp",
        available_for_delivery: true,
        available_for_collection: false,
      },
    ]);
  });

  it("preserves manually configured sides and avoids duplicating manually configured drinks", () => {
    const manualSide: ProductOptionGroup = {
      id: "manual-sides",
      name: "Sides",
      selection_type: "multiple",
      is_required: false,
      max_selections: 3,
      product_options: [{ id: "fries", name: "Fries", price_delta_cents: 0 }],
    };
    const manualDrinks: ProductOptionGroup = {
      ...manualSide,
      id: "manual-drinks",
      name: "Drinks",
    };
    const automaticDrinks = buildAutomaticMenuOptionGroups("burger", [
      item("burger", "Mains"),
      item("cola", "Drinks"),
    ]);

    expect(appendAutomaticMenuOptionGroups([manualSide], automaticDrinks).map((group) => group.name))
      .toEqual(["Sides", "Drinks"]);
    expect(appendAutomaticMenuOptionGroups([manualDrinks], automaticDrinks))
      .toEqual([manualDrinks]);
  });
});

describe("similar menu products", () => {
  it("returns up to twenty available, image-backed items from the same category", () => {
    const similar = buildSimilarMenuProducts("bread-main", [
      item("bread-main", "Bread"),
      ...Array.from({ length: 22 }, (_, index) => item(`bread-${index}`, "Bread", {
        product_images: [{ path: `bread-${index}.webp`, sort_order: 0 }],
        shop_catalogue_products: [{ size_label: "700g" }],
        available_for_delivery: true,
        available_for_collection: true,
      })),
      item("milk", "Dairy", {
        product_images: [{ path: "milk.webp", sort_order: 0 }],
        available_for_delivery: true,
      }),
      item("sold-out", "Bread", {
        track_stock: true,
        stock_count: 0,
        product_images: [{ path: "sold-out.webp", sort_order: 0 }],
        available_for_delivery: true,
      }),
      item("no-image", "Bread", { available_for_delivery: true }),
    ]);

    expect(similar).toHaveLength(20);
    expect(similar[0]).toMatchObject({
      id: "bread-0",
      size_label: "700g",
      image_path: "bread-0.webp",
    });
    expect(similar.every((product) => product.id.startsWith("bread-"))).toBe(true);
  });

  it("does not recommend items when the current product has no category", () => {
    expect(buildSimilarMenuProducts("item", [
      item("item", null),
      item("other", "Other", {
        product_images: [{ path: "other.webp", sort_order: 0 }],
        available_for_delivery: true,
      }),
    ])).toEqual([]);
  });
});

describe("alcohol product detection", () => {
  it("marks liquor products as 18+ without flagging unrelated products", () => {
    expect(isAlcoholicProduct("Liquor", "")).toBe(true);
    expect(isAlcoholicProduct("Drinks", "Craft beer 500ml")).toBe(true);
    expect(isAlcoholicProduct("Groceries", "Bread 700g")).toBe(false);
  });
});
