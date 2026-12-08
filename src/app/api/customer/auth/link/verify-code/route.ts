import { z } from "zod";
import { requireCustomer } from "@/lib/auth";
import { toResponse } from "@/lib/errors";
import { verifyCustomerPhoneLinkCode } from "@/lib/otp";

const Input = z.object({ phone: z.string().min(5).max(30), code: z.string().length(6) });

export async function POST(request: Request) {
  try {
    const user = await requireCustomer();
    const { phone, code } = Input.parse(await request.json());
    await verifyCustomerPhoneLinkCode(phone, code, user.id);
    return Response.json({ verified: true });
  } catch (error) {
    return toResponse(error);
  }
}
