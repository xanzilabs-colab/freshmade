import { z } from "zod";
import { requireCustomer } from "@/lib/auth";
import { toResponse } from "@/lib/errors";
import { sendCustomerPhoneLinkCode } from "@/lib/otp";

const Input = z.object({ phone: z.string().min(5).max(30) });

export async function POST(request: Request) {
  try {
    const user = await requireCustomer();
    const { phone } = Input.parse(await request.json());
    await sendCustomerPhoneLinkCode(phone, user.id);
    return Response.json({ message: "We sent a verification code to your WhatsApp number." });
  } catch (error) {
    return toResponse(error);
  }
}
