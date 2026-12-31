import { z } from "zod";
import { MAX_VENDOR_SUBCATEGORY_SELECTIONS } from "@/lib/vendor-category-selection";

export const VendorCategorySelectionSchema = z.object({
  mainCategoryId: z.string().uuid(),
  categoryIds: z.array(z.string().uuid()).max(MAX_VENDOR_SUBCATEGORY_SELECTIONS).default([]),
});
