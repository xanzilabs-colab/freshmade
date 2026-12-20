import { z } from "zod";
import { HttpError } from "@/lib/errors";
import { sendLoginCode } from "@/lib/otp";
import { toWhatsAppWindowResponse } from "@/lib/whatsapp-window";

const Input = z.object({ phone: z.string().min(5).max(30) });
export async function POST(request: Request) {
  try {
    const { phone } = Input.parse(await request.json());
    const result = await sendLoginCode(phone, "vendor");
    return Response.json({
      message: result.needsSignup ? "A verification code is on its way. Continue setting up your vendor account." : "A sign-in code is on its way.",
      needsSignup: result.needsSignup,
    });
  } catch (error) {
    const message = error instanceof HttpError && error.code === "whatsapp_window_closed_signup"
      ? "REGISTER"
      : "LOGIN";
    return toWhatsAppWindowResponse(error, message);
  }
}
