import { z } from "zod";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextRequest, NextResponse } from "next/server";
import { HttpError, toResponse } from "@/lib/errors";
import { verifyVendorCode } from "@/lib/otp";
import { supabaseCookieOptionsForHost } from "@/lib/supabase/cookie-options";
import { fetchWithTimeout } from "@/lib/supabase/fetch-with-timeout";

const Input = z.object({ phone: z.string().min(5).max(30), code: z.string().length(6) });
export async function POST(request: NextRequest) {
  let stage = "parse request";
  try {
    const { phone, code } = Input.parse(await request.json());
    stage = "verify code";
    const { tokenHash, userId } = await verifyVendorCode(phone, code);
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) throw new HttpError(500, "Sign-in is temporarily unavailable.");

    stage = "write session cookies to response";
    const response = NextResponse.json({ verified: true }, {
      headers: { "Cache-Control": "private, no-store" },
    });
    const supabase = createServerClient(url, key, {
      cookieOptions: supabaseCookieOptionsForHost(
        request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? request.nextUrl.host,
        request.cookies.getAll().map(({ name }) => name),
      ),
      global: { fetch: fetchWithTimeout },
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (values: { name: string; value: string; options: CookieOptions }[]) => {
          values.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    });
    const { data, error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: "magiclink" });
    if (error) throw new HttpError(500, "Could not establish a sign-in session.");
    if (!data.session || data.user?.id !== userId) {
      throw new HttpError(500, "Could not establish a sign-in session.");
    }
    console.info("Vendor WhatsApp sign-in completed and session cookies added to response.", {
      stage,
      sessionEstablished: true,
      cookieNames: response.cookies.getAll().map(({ name }) => name),
      vercelId: request.headers.get("x-vercel-id"),
    });
    return response;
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
