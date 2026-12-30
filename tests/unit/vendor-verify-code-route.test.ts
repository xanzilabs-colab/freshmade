import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/vendor/auth/verify-code/route";
import { vendorSupabaseCookieName } from "@/lib/supabase/cookie-options";

const mocks = vi.hoisted(() => ({
  createServerClient: vi.fn(),
  verifyVendorCode: vi.fn(),
}));

vi.mock("@supabase/ssr", () => ({ createServerClient: mocks.createServerClient }));
vi.mock("@/lib/otp", () => ({ verifyVendorCode: mocks.verifyVendorCode }));

describe("vendor WhatsApp verification response", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "test-anon-key");
    mocks.verifyVendorCode.mockResolvedValue({
      tokenHash: "one-time-token",
      userId: "vendor-user",
    });
    mocks.createServerClient.mockImplementation((_url, _key, options) => ({
      auth: {
        verifyOtp: async () => {
          const cookieName = options.cookieOptions.name ?? "sb-project-auth-token";
          options.cookies.setAll([
            {
              name: cookieName,
              value: "session-cookie",
              options: { path: "/", sameSite: "lax", secure: true },
            },
          ]);
          return {
            data: {
              session: { access_token: "access", refresh_token: "refresh" },
              user: { id: "vendor-user" },
            },
            error: null,
          };
        },
      },
    }));
  });

  it("sets the Supabase session cookie on the verification response", async () => {
    const request = new NextRequest("https://vendor.getfetcha.co.za/api/vendor/auth/verify-code", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ phone: "+27815918802", code: "123456" }),
    });

    const response = await POST(request);

    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toContain(`${vendorSupabaseCookieName}=session-cookie`);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.createServerClient).toHaveBeenCalledWith(
      "https://project.supabase.co",
      "test-anon-key",
      expect.objectContaining({
        cookieOptions: expect.objectContaining({ name: vendorSupabaseCookieName }),
      }),
    );
  });
});
