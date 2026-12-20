import { z } from "zod";
import { toResponse } from "@/lib/errors";
import { sendVendorSignupCode } from "@/lib/otp";
import { toWhatsAppWindowResponse } from "@/lib/whatsapp-window";

const Input = z.object({ phone: z.string().min(5).max(30) });

export async function POST(request: Request) {
  try {
    const { phone } = Input.parse(await request.json());
    await sendVendorSignupCode(phone);
    return Response.json({ message: "If you can receive messages on this WhatsApp number, a verification code is on its way." });
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "whatsapp_window_closed_signup") {
      return toWhatsAppWindowResponse(error, "REGISTER");
    }
    return toResponse(error);
  }
}
