import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { toResponse } from "@/lib/errors";
import { sendDriverPhoneLinkCode } from "@/lib/otp";
import { enforce } from "@/lib/limits/rateLimit";

const Input = z.object({ phone: z.string().min(5).max(30) });

export async function POST(request: Request) {
  try {
    const user = await requireRole("driver");
    const { phone } = Input.parse(await request.json());
    const blocked = await enforce("login", `phone:${phone}`);
    if (blocked) return blocked;
    const result = await sendDriverPhoneLinkCode(phone, user.id);
    if (result.alreadyLinked) return Response.json({ alreadyLinked: true, message: "This WhatsApp number is already verified." });
    return Response.json({ message: "We sent a verification code to your WhatsApp." });
  } catch (error) { return toResponse(error); }
}
