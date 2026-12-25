import { describe, expect, it } from "vitest";
import { prioritizeShopCatalogueDepartments, shopCatalogueDepartmentLabel } from "@/lib/shop-catalogue-labels";

describe("shop catalogue department labels", () => {
  it("uses familiar names for canonical Hubbly and Liquor departments", () => {
    expect(shopCatalogueDepartmentLabel("Vapes & Nicotine (18+)")).toBe("Hubbly & Vapes (18+)");
    expect(shopCatalogueDepartmentLabel("Wine, Beer & Spirits (18+)")).toBe("Liquor, Beer & Wine (18+)");
    expect(shopCatalogueDepartmentLabel("Drinks & Juices")).toBe("Drinks");
  });

  it("surfaces the Browse-facing groups first without mutating catalogue order", () => {
    const departments = [
      { id: "other", name: "Pantry", sort_order: 1 },
      { id: "hubbly", name: "Vapes & Nicotine (18+)", sort_order: 3 },
      { id: "liquor", name: "Wine, Beer & Spirits (18+)", sort_order: 2 },
      { id: "drinks", name: "Drinks & Juices", sort_order: 4 },
    ];

    expect(prioritizeShopCatalogueDepartments(departments).map(({ id }) => id))
      .toEqual(["drinks", "liquor", "hubbly", "other"]);
    expect(departments.map(({ id }) => id)).toEqual(["other", "hubbly", "liquor", "drinks"]);
  });
});
