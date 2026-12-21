import { z } from "zod";
import { toResponse } from "@/lib/errors";
import { sendLoginCode } from "@/lib/otp";
import { enforce } from "@/lib/limits/rateLimit";

const Input = z.object({ phone: z.string().min(5).max(30) });
export async function POST(request: Request) {
  try {
    const { phone } = Input.parse(await request.json());
    const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    const blocked = await enforce("login", `phone:${phone}`);
    if (blocked) return blocked;
    if (forwarded) {
      const ipBlocked = await enforce("login", `ip:${forwarded}`);
      if (ipBlocked) return ipBlocked;
    }
    const result = await sendLoginCode(phone, "customer");
    return Response.json(result.requiresWhatsAppLogin
      ? { requiresWhatsAppLogin: true }
      : { message: "We sent a sign-in code to your WhatsApp." });
  } catch (error) { return toResponse(error); }
}
