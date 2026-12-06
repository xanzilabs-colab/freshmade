import { z } from "zod";
import { toResponse } from "@/lib/errors";
import { sendVendorSignupCode } from "@/lib/otp";

const Input = z.object({ phone: z.string().min(5).max(30) });

export async function POST(request: Request) {
  try {
    const { phone } = Input.parse(await request.json());
    await sendVendorSignupCode(phone);
    return Response.json({ message: "If you can receive messages on this WhatsApp number, a verification code is on its way." });
  } catch (error) {
    return toResponse(error);
  }
}
