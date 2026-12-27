import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { toResponse } from "@/lib/errors";
import { verifyDriverPhoneLinkCode } from "@/lib/otp";
import { enforce } from "@/lib/limits/rateLimit";

const Input = z.object({ phone: z.string().min(5).max(30), code: z.string().length(6) });

export async function POST(request: Request) {
  try {
    const user = await requireRole("driver");
    const { phone, code } = Input.parse(await request.json());
    const blocked = await enforce("login", `phone:${phone}`);
    if (blocked) return blocked;
    await verifyDriverPhoneLinkCode(phone, code, user.id);
    return Response.json({ verified: true });
  } catch (error) { return toResponse(error); }
}
