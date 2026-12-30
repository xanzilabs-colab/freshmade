import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { middleware } from "@/middleware";
import {
  isLegacySharedDomainSessionCookie,
  isSupabaseSessionCookie,
  supabaseCookieOptions,
  supabaseCookieOptionsForHost,
  vendorSupabaseCookieName,
} from "@/lib/supabase/cookie-options";

describe("Supabase cookie scope", () => {
  it("keeps browser auth cookies scoped to the current hostname", () => {
    expect(supabaseCookieOptions).not.toHaveProperty("domain");
  });

  it("uses an isolated auth cookie name on the vendor host", () => {
    expect(supabaseCookieOptionsForHost("vendor.getfetcha.co.za").name).toBe(vendorSupabaseCookieName);
    expect(supabaseCookieOptionsForHost("vendor.getfetcha.co.za:443").name).toBe(vendorSupabaseCookieName);
    expect(supabaseCookieOptionsForHost("getfetcha.co.za")).not.toHaveProperty("name");
  });

  it("keeps the vendor cookie name when the host header is unavailable", () => {
    expect(supabaseCookieOptionsForHost(null, [`${vendorSupabaseCookieName}.0`]).name).toBe(vendorSupabaseCookieName);
  });

  it("recognizes auth-token chunks without matching OAuth verifier cookies", () => {
    expect(isSupabaseSessionCookie("sb-project-auth-token")).toBe(true);
    expect(isSupabaseSessionCookie("sb-project-auth-token.0")).toBe(true);
    expect(isSupabaseSessionCookie("sb-project-auth-token-code-verifier")).toBe(false);
    expect(isSupabaseSessionCookie(vendorSupabaseCookieName)).toBe(true);
    expect(isLegacySharedDomainSessionCookie(vendorSupabaseCookieName)).toBe(false);
  });

  it("expires legacy shared-domain auth cookies without expiring the vendor session", async () => {
    const request = new NextRequest("https://vendor.getfetcha.co.za/vendor/login", {
      headers: {
        cookie: [
          "sb-project-auth-token=legacy-session",
          "sb-project-auth-token.0=legacy-chunk",
          `${vendorSupabaseCookieName}=vendor-session`,
          "sb-project-auth-token-code-verifier=keep-for-oauth",
        ].join("; "),
      },
    });

    const response = await middleware(request);
    const setCookie = response.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("sb-project-auth-token=;");
    expect(setCookie).toContain("sb-project-auth-token.0=;");
    expect(setCookie).toContain("Domain=.getfetcha.co.za");
    expect(setCookie).not.toContain(`${vendorSupabaseCookieName}=;`);
    expect(setCookie).not.toContain("auth-token-code-verifier");
  });

  it("logs when vendor middleware redirects a protected route without a session cookie", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const request = new NextRequest("https://vendor.getfetcha.co.za/vendor");

    try {
      const response = await middleware(request);

      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toBe("https://vendor.getfetcha.co.za/vendor/login");
      expect(warn).toHaveBeenCalledWith(
        "Vendor middleware redirected because no Supabase session cookie was present.",
        expect.objectContaining({ host: "vendor.getfetcha.co.za", path: "/vendor" }),
      );
    } finally {
      warn.mockRestore();
    }
  });

  it("routes root-level Supabase callback codes to the initiating app", async () => {
    const request = new NextRequest("https://itsfreshmade.vercel.app/?code=auth-code", {
      headers: { cookie: "fetcha-auth-app=vendor" },
    });

    const response = await middleware(request);

    expect(response.headers.get("x-middleware-rewrite"))
      .toBe("https://itsfreshmade.vercel.app/auth/callback?code=auth-code&app=vendor");
  });

  it("does not forward obsolete native browser callback markers", async () => {
    const request = new NextRequest("https://itsfreshmade.vercel.app/?code=auth-code", {
      headers: { cookie: "fetcha-auth-app=driver; fetcha-auth-native=1; fetcha-auth-intent=link" },
    });

    const response = await middleware(request);

    expect(response.headers.get("x-middleware-rewrite"))
      .toBe("https://itsfreshmade.vercel.app/auth/callback?code=auth-code&app=driver");
  });

  it("routes unknown root-level auth codes through the session callback instead of landing page", async () => {
    const request = new NextRequest("https://itsfreshmade.vercel.app/?code=auth-code");

    const response = await middleware(request);

    expect(response.headers.get("x-middleware-rewrite"))
      .toBe("https://itsfreshmade.vercel.app/auth/callback?code=auth-code");
  });
});
