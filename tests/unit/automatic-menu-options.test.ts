import { describe, expect, it } from "vitest";
import { buildAutomaticMenuOptionGroups } from "@/lib/automatic-menu-options";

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
  it("adds up to six available drinks and sides from the vendor menu", () => {
    const menu = [
      item("main", "Mains"),
      item("current", "Drinks"),
      ...Array.from({ length: 8 }, (_, index) => item(`drink-${index}`, "Soft Drinks")),
      ...Array.from({ length: 8 }, (_, index) => item(`side-${index}`, "Sides")),
      item("unavailable", "Drinks", { is_available: false }),
      item("out-of-stock", "Sides", { track_stock: true, stock_count: 0 }),
    ];

    const groups = buildAutomaticMenuOptionGroups("current", menu);

    expect(groups.map((group) => group.name)).toEqual(["Drinks", "Sides"]);
    expect(groups.map((group) => group.product_options.length)).toEqual([6, 6]);
    expect(groups.every((group) => !group.is_required && group.selection_type === "multiple" && group.max_selections === 6)).toBe(true);
    expect(groups[0].product_options[0]).toMatchObject({
      id: "auto-menu:current:drinks:drink-0",
      price_delta_cents: 1500,
    });
    expect(groups.flatMap((group) => group.product_options.map((option) => option.name))).not.toContain("current");
  });

  it("returns no groups when the vendor has no eligible drinks or sides", () => {
    expect(buildAutomaticMenuOptionGroups("main", [
      item("main", "Mains"),
      item("unavailable", "Drinks", { is_available: false }),
      item("out-of-stock", "Sides", { track_stock: true, stock_count: 0 }),
    ])).toEqual([]);
  });
});
