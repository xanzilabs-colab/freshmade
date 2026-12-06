import { z } from "zod";
import { HttpError, toResponse } from "@/lib/errors";
import { sendLoginCode } from "@/lib/otp";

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
    if (error instanceof HttpError && error.status === 429) return toResponse(error);
    if (error instanceof HttpError && error.status === 400) return toResponse(error);
    return toResponse(error);
  }
}
