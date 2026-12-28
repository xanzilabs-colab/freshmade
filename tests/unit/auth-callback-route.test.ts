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
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: { code: "session_not_found" } });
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

  it("exchanges web callbacks on the initiating server session and routes to the vendor portal", async () => {
    mocks.getUser
      .mockResolvedValueOnce({ data: { user: null }, error: { code: "session_not_found" } })
      .mockResolvedValueOnce({ data: { user: { id: "oauth-user" } }, error: null });
    const request = new NextRequest(
      "https://vendor.getfetcha.co.za/auth/callback/vendor?intent=link&code=auth-code",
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
    mocks.getUser
      .mockResolvedValueOnce({ data: { user: null }, error: { code: "session_not_found" } })
      .mockResolvedValueOnce({ data: { user: { id: "oauth-user" } }, error: null });
    const request = new NextRequest("https://itsfreshmade.vercel.app/auth/callback?code=auth-code");

    const response = await GET(request);
    const location = new URL(response.headers.get("location") ?? "");

    expect(location.pathname).toBe("/vendor");
    expect(mocks.exchangeCodeForSession).toHaveBeenCalledWith("auth-code");
  });

  it("routes a valid existing session home without attempting a missing-code exchange", async () => {
    mocks.getUser.mockResolvedValueOnce({ data: { user: { id: "oauth-user" } }, error: null });
    const request = new NextRequest("https://vendor.getfetcha.co.za/auth/callback/vendor");

    const response = await GET(request);
    const location = new URL(response.headers.get("location") ?? "");

    expect(location.pathname).toBe("/vendor");
    expect(mocks.exchangeCodeForSession).not.toHaveBeenCalled();
  });

  it("keeps an app-specific callback on its own role even if a query requests another app", async () => {
    mocks.getUser
      .mockResolvedValueOnce({ data: { user: null }, error: { code: "session_not_found" } })
      .mockResolvedValueOnce({ data: { user: { id: "oauth-user" } }, error: null });
    const request = new NextRequest(
      "https://vendor.getfetcha.co.za/auth/callback/vendor?app=driver&code=auth-code",
    );

    const response = await GET(request);

    expect(new URL(response.headers.get("location") ?? "").pathname).toBe("/vendor");
  });

  it("keeps a callback on its host even if its path requests another app", async () => {
    mocks.getUser
      .mockResolvedValueOnce({ data: { user: null }, error: { code: "session_not_found" } })
      .mockResolvedValueOnce({ data: { user: { id: "oauth-user" } }, error: null });
    const request = new NextRequest(
      "https://vendor.getfetcha.co.za/auth/callback/customer?code=auth-code",
    );

    const response = await GET(request);

    expect(new URL(response.headers.get("location") ?? "").pathname).toBe("/vendor");
  });

  it("routes a production root callback according to its app hostname", async () => {
    mocks.maybeSingle.mockResolvedValue({ data: { role: "driver" }, error: null });
    mocks.getUser
      .mockResolvedValueOnce({ data: { user: null }, error: { code: "session_not_found" } })
      .mockResolvedValueOnce({ data: { user: { id: "oauth-user" } }, error: null });
    const request = new NextRequest(
      "https://driver.getfetcha.co.za/auth/callback?code=auth-code",
    );

    const response = await GET(request);

    expect(new URL(response.headers.get("location") ?? "").pathname).toBe("/driver");
    expect(mocks.exchangeCodeForSession).toHaveBeenCalledWith("auth-code");
  });

  it("preserves an authenticated identity-link callback and routes the user back to profile", async () => {
    mocks.getUser
      .mockResolvedValueOnce({ data: { user: { id: "oauth-user" } }, error: null })
      .mockResolvedValueOnce({ data: { user: { id: "oauth-user" } }, error: null });
    mocks.maybeSingle.mockResolvedValue({ data: { role: "customer" }, error: null });
    const request = new NextRequest(
      "https://app.getfetcha.co.za/auth/callback/customer?intent=link&code=auth-code",
    );

    const response = await GET(request);

    expect(new URL(response.headers.get("location") ?? "").pathname).toBe("/account/profile");
    expect(mocks.exchangeCodeForSession).toHaveBeenCalledWith("auth-code");
  });

  it("ignores a stale shared intent cookie on a normal role-specific callback", async () => {
    mocks.getUser
      .mockResolvedValueOnce({ data: { user: null }, error: { code: "session_not_found" } })
      .mockResolvedValueOnce({ data: { user: { id: "oauth-user" } }, error: null });
    mocks.maybeSingle.mockResolvedValue({ data: { role: "customer" }, error: null });
    const request = new NextRequest(
      "https://app.getfetcha.co.za/auth/callback/customer?code=auth-code",
      { headers: { cookie: "fetcha-auth-intent=link" } },
    );

    const response = await GET(request);

    expect(new URL(response.headers.get("location") ?? "").pathname).toBe("/order");
  });
});
