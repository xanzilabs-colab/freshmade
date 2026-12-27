import { describe, expect, it } from "vitest";
import { BUTCHERY_VENDOR_SUBCATEGORIES } from "@/lib/shop/taxonomy";

describe("Butchery vendor taxonomy", () => {
  it("provides the four signup subcategories with stable slugs and hints", () => {
    expect(BUTCHERY_VENDOR_SUBCATEGORIES.map(({ slug }) => slug)).toEqual([
      "red-meat",
      "poultry",
      "braai-wors",
      "offal",
    ]);
    expect(BUTCHERY_VENDOR_SUBCATEGORIES.every(({ hint }) => hint.length > 0)).toBe(true);
  });
});
