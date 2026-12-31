import { z } from "zod";
import { toResponse } from "@/lib/errors";
import { completeVendorSignup } from "@/lib/vendor-signup";
import { VendorCategorySelectionSchema } from "@/lib/vendor-category-selection-schema";

const Input = VendorCategorySelectionSchema.extend({
  phone: z.string().min(5).max(30),
  code: z.string().regex(/^\d{6}$/),
  fullName: z.string().trim().min(2).max(80),
  businessName: z.string().trim().min(2).max(60),
  email: z.string().trim().email().max(254).or(z.literal("")).optional(),
  privacyAccepted: z.literal(true),
});

export async function POST(request: Request) {
  try {
    const input = Input.parse(await request.json());
    const result = await completeVendorSignup(input);
    return Response.json({ created: true, vendorId: result.vendorId });
  } catch (error) {
    return toResponse(error);
  }
}
