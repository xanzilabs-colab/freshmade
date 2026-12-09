import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { toResponse } from "@/lib/errors";
import { verifyPhoneLinkCode } from "@/lib/otp";

const Input = z.object({ phone: z.string().min(5).max(30), code: z.string().length(6) });

export async function POST(request: Request) {
  try {
    const user = await requireRole("admin");
    const { phone, code } = Input.parse(await request.json());
    await verifyPhoneLinkCode(phone, code, user.id, "admin");
    return Response.json({ verified: true });
  } catch (error) {
    return toResponse(error);
  }
}
