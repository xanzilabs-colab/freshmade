import { z } from "zod";
import { toResponse } from "@/lib/errors";
import { sendLoginCode } from "@/lib/otp";

const Input = z.object({ phone: z.string().min(5).max(30) });
export async function POST(request: Request) {
  try {
    const { phone } = Input.parse(await request.json());
    const result = await sendLoginCode(phone, "customer");
    return Response.json(result.requiresWhatsAppLogin
      ? { requiresWhatsAppLogin: true }
      : { message: "We sent a sign-in code to your WhatsApp." });
  } catch (error) { return toResponse(error); }
}
