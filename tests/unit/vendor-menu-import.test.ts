import { describe, expect, it } from "vitest";
import { parseVendorMenuJson } from "@/lib/vendor-menu-import";

describe("vendor menu JSON import", () => {
  it("parses Rand prices and preserves duplicate names as separate menu items", () => {
    const items = parseVendorMenuJson(JSON.stringify({
      items: [
        { name: "Chicken Kotas", description: "Chicken, chips and sauce", category: "Kotas", price: "R77.50" },
        { name: "Chicken Kotas", category: "Specials", price: 89.99 },
      ],
    }));

    expect(items).toMatchObject([
      { name: "Chicken Kotas", description: "Chicken, chips and sauce", menuCategory: "Kotas", priceCents: 7_750 },
      { name: "Chicken Kotas", menuCategory: "Specials", priceCents: 8_999 },
    ]);
  });

  it("accepts an array and explicit cents while applying menu defaults", () => {
    expect(parseVendorMenuJson(JSON.stringify([{ name: "Chips", priceCents: 2_500 }]))).toMatchObject([
      {
        name: "Chips",
        menuCategory: "Other",
        priceCents: 2_500,
        isAvailable: true,
        availableForDelivery: true,
        availableForCollection: true,
        optionGroups: [],
      },
    ]);
  });

  it("accepts up to 500 items and rejects larger imports", () => {
    const rows = Array.from({ length: 500 }, (_, index) => ({ name: `Item ${index}`, price: 25 }));
    expect(parseVendorMenuJson(JSON.stringify(rows))).toHaveLength(500);
    rows.push({ name: "One too many", price: 25 });
    expect(() => parseVendorMenuJson(JSON.stringify(rows))).toThrow("no more than 500");
  });

  it("rejects malformed entries and unsupported images", () => {
    expect(() => parseVendorMenuJson("{")).toThrow("not valid JSON");
    expect(() => parseVendorMenuJson(JSON.stringify([{ name: "Chips", price: 25, imageUrl: "https://example.test/chips.jpg" }]))).toThrow("images are not imported");
  });
});
