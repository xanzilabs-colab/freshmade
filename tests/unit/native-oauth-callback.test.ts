import { describe, expect, it } from "vitest";
import { buildNativeOAuthCallbackPath } from "@/lib/native-oauth-callback";

describe("native OAuth callback path", () => {
  it("uses a non-code query key so Supabase does not auto-exchange before the client callback", () => {
    const path = buildNativeOAuthCallbackPath(
      "customer",
      new URLSearchParams("app=customer&code=auth-code&intent=link"),
    );
    const params = new URL(path, "https://app.getfetcha.co.za").searchParams;

    expect(params.get("oauth_code")).toBe("auth-code");
    expect(params.has("code")).toBe(false);
    expect(params.get("intent")).toBe("link");
  });

  it("rejects callback links for another app", () => {
    const path = buildNativeOAuthCallbackPath(
      "driver",
      new URLSearchParams("app=vendor&code=auth-code"),
    );
    const params = new URL(path, "https://driver.getfetcha.co.za").searchParams;

    expect(params.get("error")).toBe("invalid_app");
    expect(params.has("oauth_code")).toBe(false);
  });
});
