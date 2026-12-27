import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  supabaseAdmin: vi.fn(),
  supabaseServer: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: mocks.supabaseAdmin }));
vi.mock("@/lib/supabase/server", () => ({ supabaseServer: mocks.supabaseServer }));

import { GET } from "@/app/auth/callback/route";

describe("OAuth callback routing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns root-host native callbacks to the app instead of exchanging PKCE on the server", async () => {
    const request = new NextRequest(
      "https://itsfreshmade.vercel.app/auth/callback?code=auth-code",
      { headers: { cookie: "fetcha-auth-app=driver; fetcha-auth-native=1" } },
    );

    const response = await GET(request);

    const location = new URL(response.headers.get("location") ?? "");
    expect(location.protocol).toBe("co.za.freshamade.app.driver:");
    expect(location.hostname).toBe("auth");
    expect(location.pathname).toBe("/callback");
    expect(location.searchParams.get("code")).toBe("auth-code");
    expect(location.searchParams.get("app")).toBe("driver");
    expect(mocks.supabaseServer).not.toHaveBeenCalled();
  });

  it("does not interpret the bootstrap native marker on another host", async () => {
    const request = new NextRequest(
      "https://app.getfetcha.co.za/auth/callback",
      { headers: { cookie: "fetcha-auth-app=customer; fetcha-auth-native=1" } },
    );

    const response = await GET(request);

    expect(new URL(response.headers.get("location") ?? "").protocol).toBe("https:");
    expect(mocks.supabaseServer).not.toHaveBeenCalled();
  });

  it("sends web callbacks to browser-side PKCE completion and preserves app intent", async () => {
    const request = new NextRequest(
      "https://vendor.getfetcha.co.za/auth/callback/vendor?code=auth-code",
      { headers: { cookie: "fetcha-auth-intent=link" } },
    );

    const response = await GET(request);
    const location = new URL(response.headers.get("location") ?? "");

    expect(location.pathname).toBe("/auth/google/complete");
    expect(location.searchParams.get("code")).toBe("auth-code");
    expect(location.searchParams.get("app")).toBe("vendor");
    expect(location.searchParams.get("intent")).toBe("link");
    expect(mocks.supabaseServer).not.toHaveBeenCalled();
  });

  it("keeps role inference available for legacy root callbacks", async () => {
    const request = new NextRequest("https://itsfreshmade.vercel.app/auth/callback?code=auth-code");

    const response = await GET(request);
    const location = new URL(response.headers.get("location") ?? "");

    expect(location.pathname).toBe("/auth/google/complete");
    expect(location.searchParams.get("app")).toBeNull();
    expect(location.searchParams.get("code")).toBe("auth-code");
    expect(mocks.supabaseServer).not.toHaveBeenCalled();
  });
});
