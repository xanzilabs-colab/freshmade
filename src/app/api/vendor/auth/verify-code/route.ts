import { z } from "zod";
import { toResponse } from "@/lib/errors";
import { verifyVendorCode } from "@/lib/otp";

const Input = z.object({ phone: z.string().min(5).max(30), code: z.string().length(6) });
export async function POST(request: Request) {
  try {
    const { phone, code } = Input.parse(await request.json());
    const result = await verifyVendorCode(phone, code);
    return Response.json(
      { verified: true, sessionTokenHash: result.sessionTokenHash },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return toResponse(error);
  }
}
