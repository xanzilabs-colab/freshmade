import { z } from "zod";
import { toResponse } from "@/lib/errors";
import { sendLoginCode } from "@/lib/otp";

const Input = z.object({ phone: z.string().min(5).max(30) });
export async function POST(request: Request) {
  try {
    const { phone } = Input.parse(await request.json());
    await sendLoginCode(phone, "customer");
    return Response.json({ message: "If this number is verified, a code is on its way." });
  } catch (error) { return toResponse(error); }
}
