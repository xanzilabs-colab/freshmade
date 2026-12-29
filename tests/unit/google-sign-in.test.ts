import { afterEach, describe, expect, it, vi } from "vitest";
import { googleSignInEnabled } from "@/lib/google-sign-in";

afterEach(() => vi.unstubAllEnvs());

describe("Google sign-in visibility setting", () => {
  it("hides Google sign-in when explicitly disabled", () => {
    vi.stubEnv("NEXT_PUBLIC_ENABLE_GOOGLE_SIGN_IN", "false");

    expect(googleSignInEnabled()).toBe(false);
  });

  it("shows Google sign-in when enabled or not explicitly disabled", () => {
    vi.stubEnv("NEXT_PUBLIC_ENABLE_GOOGLE_SIGN_IN", "true");
    expect(googleSignInEnabled()).toBe(true);

    vi.stubEnv("NEXT_PUBLIC_ENABLE_GOOGLE_SIGN_IN", "");
    expect(googleSignInEnabled()).toBe(true);
  });
});
