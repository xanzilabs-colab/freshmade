import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  exchangeCodeForSession: vi.fn(),
  getUser: vi.fn(),
  maybeSingle: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  signOut: vi.fn(),
  from: vi.fn(),
  supabaseAdmin: vi.fn(),
  supabaseServer: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: mocks.supabaseAdmin }));
vi.mock("@/lib/supabase/server", () => ({ supabaseServer: mocks.supabaseServer }));

import { GET } from "@/app/auth/callback/route";

describe("OAuth callback routing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.exchangeCodeForSession.mockResolvedValue({ error: null });
    mocks.getUser.mockResolvedValue({ data: { user: { id: "oauth-user" } }, error: null });
    mocks.maybeSingle.mockResolvedValue({ data: { role: "vendor" }, error: null });
    mocks.eq.mockReturnValue({ maybeSingle: mocks.maybeSingle });
    mocks.select.mockReturnValue({ eq: mocks.eq });
    mocks.from.mockReturnValue({ select: mocks.select });
    mocks.supabaseAdmin.mockReturnValue({ from: mocks.from });
    mocks.signOut.mockResolvedValue({ error: null });
    mocks.supabaseServer.mockResolvedValue({
      auth: {
        exchangeCodeForSession: mocks.exchangeCodeForSession,
        getUser: mocks.getUser,
        signOut: mocks.signOut,
      },
    });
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

  it("exchanges web callbacks on the initiating server session and routes to the vendor portal", async () => {
    const request = new NextRequest(
      "https://vendor.getfetcha.co.za/auth/callback/vendor?code=auth-code",
      { headers: { cookie: "fetcha-auth-intent=link" } },
    );

    const response = await GET(request);
    const location = new URL(response.headers.get("location") ?? "");

    expect(location.pathname).toBe("/vendor");
    expect(mocks.exchangeCodeForSession).toHaveBeenCalledWith("auth-code");
    expect(mocks.from).toHaveBeenCalledWith("profiles");
  });

  it("returns a retry destination if server-side PKCE exchange has no verifier", async () => {
    mocks.exchangeCodeForSession.mockResolvedValue({
      error: { code: "pkce_code_verifier_not_found" },
    });
    const request = new NextRequest(
      "https://vendor.getfetcha.co.za/auth/callback/vendor?code=auth-code",
      { headers: { cookie: "fetcha-auth-app=vendor" } },
    );

    const response = await GET(request);
    const location = new URL(response.headers.get("location") ?? "");

    expect(location.pathname).toBe("/vendor/login");
    expect(location.searchParams.get("oauth")).toBe("retry");
  });

  it("routes legacy root callbacks based on the authenticated account role", async () => {
    const request = new NextRequest("https://itsfreshmade.vercel.app/auth/callback?code=auth-code");

    const response = await GET(request);
    const location = new URL(response.headers.get("location") ?? "");

    expect(location.pathname).toBe("/vendor");
    expect(mocks.exchangeCodeForSession).toHaveBeenCalledWith("auth-code");
  });
});
