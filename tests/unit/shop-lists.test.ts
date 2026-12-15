import { describe, expect, it } from "vitest";
import {
  calculateShopListHoldingCents,
  countActiveShopLists,
  normalizeShopListGroup,
  parseShopListBudget,
} from "@/lib/shop-lists";

describe("Shop List helpers", () => {
  it("holds the remaining budget after catalogue-priced items", () => {
    expect(calculateShopListHoldingCents(25_000, 8_350, 5_000)).toBe(16_650);
    expect(calculateShopListHoldingCents(5_000, 8_350, 5_000)).toBe(0);
    expect(calculateShopListHoldingCents(null, 8_350, 5_000)).toBe(5_000);
  });

  it("sends unknown Gemini groups to Other", () => {
    expect(normalizeShopListGroup("Liquor (18+)")).toBe("Liquor (18+)");
    expect(normalizeShopListGroup("Made-up section")).toBe("Other");
  });

  it("excludes drafts and closed lists from the Browse badge", () => {
    expect(countActiveShopLists(["draft", "submitted", "shopping", "closed", "cancelled"])).toBe(2);
  });

  it("converts valid rand input to integer cents and rejects malformed amounts", () => {
    expect(parseShopListBudget("123,45")).toBe(12_345);
    expect(parseShopListBudget("")).toBeNull();
    expect(() => parseShopListBudget("12.345")).toThrow("Enter a valid budget in rand.");
  });
});
