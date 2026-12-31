import { z } from "zod";
import { toResponse } from "@/lib/errors";
import { completeVendorAccountSignup } from "@/lib/vendor-signup";
import { VendorCategorySelectionSchema } from "@/lib/vendor-category-selection-schema";

const Input = VendorCategorySelectionSchema.extend({
  fullName: z.string().trim().min(2).max(80),
  businessName: z.string().trim().min(2).max(60),
  privacyAccepted: z.literal(true),
});

export async function POST(request: Request) {
  try {
    const result = await completeVendorAccountSignup(Input.parse(await request.json()));
    return Response.json({ created: true, vendorId: result.vendorId });
  } catch (error) {
    return toResponse(error);
  }
}
