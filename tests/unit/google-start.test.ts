import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  appAuthCallbackUrl: vi.fn(),
  browserOpen: vi.fn(),
  isNativePlatform: vi.fn(),
  linkIdentity: vi.fn(),
  signInWithOAuth: vi.fn(),
  supabaseBrowser: vi.fn(),
}));

vi.mock("@capacitor/browser", () => ({ Browser: { open: mocks.browserOpen } }));
vi.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: mocks.isNativePlatform } }));
vi.mock("@/lib/supabase/auth-callback-url", () => ({ appAuthCallbackUrl: mocks.appAuthCallbackUrl }));
vi.mock("@/lib/supabase/browser", () => ({ supabaseBrowser: mocks.supabaseBrowser }));

import { startGoogleAuth } from "@/lib/supabase/google";

describe("Google sign-in launcher", () => {
  const assign = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("window", { location: { assign } });
    mocks.isNativePlatform.mockReturnValue(false);
    mocks.appAuthCallbackUrl.mockReturnValue(new URL("https://vendor.getfetcha.co.za/auth/callback/vendor"));
    mocks.signInWithOAuth.mockResolvedValue({
      data: { url: "https://project.supabase.co/auth/v1/authorize?provider=google" },
      error: null,
    });
    mocks.linkIdentity.mockResolvedValue({
      data: { url: "https://project.supabase.co/auth/v1/authorize?provider=google" },
      error: null,
    });
    mocks.supabaseBrowser.mockReturnValue({
      auth: { signInWithOAuth: mocks.signInWithOAuth, linkIdentity: mocks.linkIdentity },
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  it("navigates web sign-in explicitly after requesting the provider URL", async () => {
    await startGoogleAuth("vendor");

    expect(mocks.signInWithOAuth).toHaveBeenCalledWith({
      provider: "google",
      options: {
        redirectTo: "https://vendor.getfetcha.co.za/auth/callback/vendor",
        skipBrowserRedirect: true,
      },
    });
    expect(assign).toHaveBeenCalledWith("https://project.supabase.co/auth/v1/authorize?provider=google");
  });

  it("opens the native OAuth bootstrap flow for driver sign-in", async () => {
    mocks.isNativePlatform.mockReturnValue(true);
    mocks.appAuthCallbackUrl.mockReturnValue(new URL("https://driver.getfetcha.co.za/auth/callback/driver?native=1"));

    await startGoogleAuth("driver");

    expect(mocks.browserOpen).toHaveBeenCalledOnce();
    const bootstrapUrl = new URL(mocks.browserOpen.mock.calls[0][0].url);
    expect(bootstrapUrl.origin).toBe("https://itsfreshmade.vercel.app");
    expect(bootstrapUrl.pathname).toBe("/auth/native-oauth/start");
    expect(bootstrapUrl.searchParams.get("app")).toBe("driver");
    expect(bootstrapUrl.searchParams.get("authorize_url")).toBe("https://project.supabase.co/auth/v1/authorize?provider=google");
    expect(assign).not.toHaveBeenCalled();
  });
});
