import { z } from "zod";
import { HttpError, toResponse } from "@/lib/errors";
import { sendLoginCode } from "@/lib/otp";

const Input = z.object({ phone: z.string().min(5).max(30) });
export async function POST(request: Request) {
  try {
    const { phone } = Input.parse(await request.json());
    await sendLoginCode(phone, "vendor");
    return Response.json({ message: "If this number has an account, a code is on its way." });
  } catch (error) {
    if (error instanceof HttpError && error.status === 429) return toResponse(error);
    if (error instanceof HttpError && error.status === 400) return toResponse(error);
    return toResponse(error);
  }
}
