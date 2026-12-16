import { describe, expect, it } from "vitest";
import { normalizePlatformMenuJson } from "@/lib/platform-menu-import";

describe("platform-managed menu import", () => {
  it("normalizes the simple shop menu fields and keeps HTTPS images", () => {
    expect(normalizePlatformMenuJson(JSON.stringify([{
      name: "Chicken Kotas",
      description: "Chicken, chips and sauce",
      category: "Kotas",
      price: "R77.00",
      imageUrl: "https://cdn.example.test/kotas.webp",
    }]))).toEqual([{
      name: "Chicken Kotas",
      description: "Chicken, chips and sauce",
      menuCategory: "Kotas",
      categoryIsMissing: false,
      priceCents: 7_700,
      imageUrl: "https://cdn.example.test/kotas.webp",
    }]);
  });

  it("uses menu_category when provided in a JSON menu", () => {
    const [item] = normalizePlatformMenuJson(JSON.stringify([{
      name: "Chips",
      price: 25,
      menu_category: "Sides",
    }]));
    expect(item.menuCategory).toBe("Sides");
    expect(item.categoryIsMissing).toBe(false);
  });

  it("marks omitted categories for the AI suggestion pass", () => {
    const [item] = normalizePlatformMenuJson(JSON.stringify([{ name: "Chips", price: 25 }]));
    expect(item).toMatchObject({ menuCategory: "Other", categoryIsMissing: true });
  });

  it("rejects non-HTTPS image locations before import", () => {
    expect(() => normalizePlatformMenuJson(JSON.stringify([{
      name: "Chicken Kotas",
      price: 77,
      imageUrl: "http://cdn.example.test/kotas.webp",
    }]))).toThrow("must be an HTTPS URL");
  });
});
