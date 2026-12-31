import { describe, expect, it } from "vitest";
import { MAX_VENDOR_SUBCATEGORY_SELECTIONS } from "@/lib/vendor-category-selection";
import { VendorCategorySelectionSchema } from "@/lib/vendor-category-selection-schema";

describe("vendor category selection", () => {
  it("accepts the same 20-subcategory limit used by vendor profile settings", () => {
    const categoryIds = Array.from({ length: MAX_VENDOR_SUBCATEGORY_SELECTIONS }, (_, index) => (
      `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`
    ));

    expect(VendorCategorySelectionSchema.safeParse({
      mainCategoryId: "00000000-0000-4000-8000-000000000100",
      categoryIds,
    }).success).toBe(true);
    expect(VendorCategorySelectionSchema.safeParse({
      mainCategoryId: "00000000-0000-4000-8000-000000000100",
      categoryIds: [...categoryIds, "00000000-0000-4000-8000-000000000021"],
    }).success).toBe(false);
  });
});
