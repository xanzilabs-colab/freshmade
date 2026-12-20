import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { sendCustomerPhoneLinkCode } from "@/lib/otp";
import { toWhatsAppWindowResponse } from "@/lib/whatsapp-window";

const Input = z.object({ phone: z.string().min(5).max(30) });

export async function POST(request: Request) {
  try {
    const user = await requireRole("admin");
    const { phone } = Input.parse(await request.json());
    const result = await sendCustomerPhoneLinkCode(phone, user.id);
    return Response.json({ phone: result.phone, message: "We sent a verification code to your WhatsApp number." });
  } catch (error) {
    return toWhatsAppWindowResponse(error, "Hi, I need help linking WhatsApp to my Fetcha administrator account.");
  }
}
