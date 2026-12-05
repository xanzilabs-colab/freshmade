import { z } from "zod";
import { toResponse } from "@/lib/errors";
import { completeClaim } from "@/lib/claim";

const Input = z.object({ password: z.string().min(8).max(128).optional() });
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await params;
    const { password } = Input.parse(await request.json());
    await completeClaim(token, password);
    return Response.json({ claimed: true });
  } catch (error) { return toResponse(error); }
}
