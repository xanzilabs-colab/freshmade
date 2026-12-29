import { z } from "zod";
import { HttpError, toResponse } from "@/lib/errors";
import { verifyVendorCode } from "@/lib/otp";

const Input = z.object({ phone: z.string().min(5).max(30), code: z.string().length(6) });
export async function POST(request: Request) {
  let stage = "parse request";
  try {
    const { phone, code } = Input.parse(await request.json());
    stage = "verify code and establish session";
    const { session } = await verifyVendorCode(phone, code);
    console.info("Vendor WhatsApp sign-in verification completed.", {
      stage,
      sessionEstablished: true,
      vercelId: request.headers.get("x-vercel-id"),
    });
    return Response.json({
      verified: true,
      session: { access_token: session.access_token, refresh_token: session.refresh_token },
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Vendor WhatsApp sign-in verification failed.", {
      stage,
      vercelId: request.headers.get("x-vercel-id"),
      errorType: error instanceof Error ? error.name : "UnknownError",
      ...(error instanceof HttpError ? { status: error.status, code: error.code ?? "http_error" } : {}),
    });
    return toResponse(error);
  }
}
