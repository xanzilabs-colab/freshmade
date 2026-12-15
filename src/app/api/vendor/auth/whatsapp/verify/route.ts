import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { toResponse } from "@/lib/errors";
import { verifyVendorPhoneLinkCode } from "@/lib/otp";

const Input = z.object({
  phone: z.string().min(5).max(30),
  code: z.string().regex(/^\d{6}$/),
});

export async function POST(request: Request) {
  try {
    const { user } = await requireVendor();
    const { phone, code } = Input.parse(await request.json());
    const result = await verifyVendorPhoneLinkCode(phone, code, user.id);
    return Response.json({ verified: true, phone: result.phone });
  } catch (error) {
    return toResponse(error);
  }
}
