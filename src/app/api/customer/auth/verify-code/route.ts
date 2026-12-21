import { z } from "zod";
import { toResponse } from "@/lib/errors";
import { verifyLoginCode } from "@/lib/otp";
import { enforce } from "@/lib/limits/rateLimit";

const Input = z.object({ phone: z.string().min(5).max(30), code: z.string().length(6) });
export async function POST(request: Request) {
  try {
    const { phone, code } = Input.parse(await request.json());
    const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    const blocked = await enforce("login", `phone:${phone}`);
    if (blocked) return blocked;
    if (forwarded) {
      const ipBlocked = await enforce("login", `ip:${forwarded}`);
      if (ipBlocked) return ipBlocked;
    }
    await verifyLoginCode(phone, code, "customer");
    return Response.json({ verified: true });
  } catch (error) { return toResponse(error); }
}
