import { z } from "zod";
import { toResponse } from "@/lib/errors";
import { verifyLoginCode } from "@/lib/otp";

const Input = z.object({ phone: z.string().min(5).max(30), code: z.string().length(6) });
export async function POST(request: Request) {
  try {
    const { phone, code } = Input.parse(await request.json());
    await verifyLoginCode(phone, code, "customer");
    return Response.json({ verified: true });
  } catch (error) { return toResponse(error); }
}
