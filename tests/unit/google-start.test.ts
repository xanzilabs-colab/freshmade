import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  appAuthCallbackUrl: vi.fn(),
  isNativePlatform: vi.fn(() => false),
  nativeInitialize: vi.fn(),
  nativeLogin: vi.fn(),
  linkIdentity: vi.fn(),
  signInWithIdToken: vi.fn(),
  signOut: vi.fn(),
  signInWithOAuth: vi.fn(),
  from: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  maybeSingle: vi.fn(),
  supabaseBrowser: vi.fn(),
}));

vi.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: mocks.isNativePlatform } }));
vi.mock("@capgo/capacitor-social-login", () => ({
  SocialLogin: { initialize: mocks.nativeInitialize, login: mocks.nativeLogin },
}));
vi.mock("@/lib/supabase/auth-callback-url", () => ({ appAuthCallbackUrl: mocks.appAuthCallbackUrl }));
vi.mock("@/lib/supabase/browser", () => ({ supabaseBrowser: mocks.supabaseBrowser }));

import { startGoogleAuth } from "@/lib/supabase/google";

describe("Google sign-in launcher", () => {
  const assign = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("window", {
      location: { assign, hostname: "vendor.getfetcha.co.za" },
    });
    vi.stubGlobal("navigator", { userAgent: "FetchaNative/vendor" });
    vi.stubEnv("NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID", "web-client-id");
    mocks.appAuthCallbackUrl.mockReturnValue(new URL("https://vendor.getfetcha.co.za/auth/callback/vendor"));
    mocks.signInWithOAuth.mockResolvedValue({
      data: { url: "https://project.supabase.co/auth/v1/authorize?provider=google" },
      error: null,
    });
    mocks.linkIdentity.mockResolvedValue({
      data: { url: "https://project.supabase.co/auth/v1/authorize?provider=google" },
      error: null,
    });
    mocks.signInWithIdToken.mockResolvedValue({ data: { user: { id: "vendor-user" } }, error: null });
    mocks.signOut.mockResolvedValue({ error: null });
    mocks.nativeInitialize.mockResolvedValue(undefined);
    mocks.nativeLogin.mockResolvedValue({ result: { responseType: "online", idToken: "google-id-token" } });
    mocks.maybeSingle.mockResolvedValue({ data: { role: "vendor" }, error: null });
    mocks.eq.mockReturnValue({ maybeSingle: mocks.maybeSingle });
    mocks.select.mockReturnValue({ eq: mocks.eq });
    mocks.from.mockReturnValue({ select: mocks.select });
    mocks.supabaseBrowser.mockReturnValue({
      auth: {
        signInWithOAuth: mocks.signInWithOAuth,
        linkIdentity: mocks.linkIdentity,
        signInWithIdToken: mocks.signInWithIdToken,
        signOut: mocks.signOut,
      },
      from: mocks.from,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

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

  it("uses a nonce-bound native Google ID token and routes the authenticated role in-app", async () => {
    mocks.isNativePlatform.mockReturnValue(true);

    await startGoogleAuth("vendor");

    expect(mocks.appAuthCallbackUrl).not.toHaveBeenCalled();
    expect(mocks.nativeInitialize).toHaveBeenCalledWith({
      google: { webClientId: "web-client-id", mode: "online" },
    });
    const rawNonce = mocks.signInWithIdToken.mock.calls[0][0].nonce as string;
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(rawNonce));
    const hashedNonce = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
    expect(mocks.nativeLogin).toHaveBeenCalledWith({
      provider: "google",
      options: { scopes: ["email", "profile"], nonce: hashedNonce },
    });
    expect(mocks.signInWithIdToken).toHaveBeenCalledWith({
      provider: "google",
      token: "google-id-token",
      nonce: rawNonce,
    });
    expect(assign).toHaveBeenCalledWith("/vendor");
    expect(mocks.signInWithOAuth).not.toHaveBeenCalled();
  });

  it("does not fall back to browser OAuth for native identity linking", async () => {
    mocks.isNativePlatform.mockReturnValue(true);

    await expect(startGoogleAuth("customer", true))
      .rejects.toThrow("Connect Google from the web app.");
    expect(mocks.nativeLogin).not.toHaveBeenCalled();
    expect(mocks.signInWithOAuth).not.toHaveBeenCalled();
  });
});
