import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { appAuthCallbackUrl } from "@/lib/supabase/auth-callback-url";

const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");

function setBrowserLocation(hostname: string, origin: string) {
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { location: { hostname, origin, protocol: new URL(origin).protocol } },
  });
}

afterEach(() => {
  if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
  else Reflect.deleteProperty(globalThis, "window");
});

beforeEach(() => {
  setBrowserLocation("vendor.getfetcha.co.za", "https://vendor.getfetcha.co.za");
});

describe("appAuthCallbackUrl", () => {
  it("returns production callbacks to each app host using the configured callback path", () => {
    expect(appAuthCallbackUrl("vendor").toString())
      .toBe("https://vendor.getfetcha.co.za/auth/callback");
    expect(appAuthCallbackUrl("driver").toString())
      .toBe("https://driver.getfetcha.co.za/auth/callback");
  });

  it("canonicalizes obsolete Fetcha hosts to the role-specific app host", () => {
    setBrowserLocation("vendor.freshamade.co.za", "https://vendor.freshamade.co.za");

    expect(appAuthCallbackUrl("vendor").toString())
      .toBe("https://vendor.getfetcha.co.za/auth/callback");
  });

  it("keeps Vercel preview callbacks on the preview origin", () => {
    setBrowserLocation("itsfreshmade.vercel.app", "https://itsfreshmade.vercel.app");

    expect(appAuthCallbackUrl("customer").toString())
      .toBe("https://itsfreshmade.vercel.app/auth/callback/customer");
  });

  it("preserves identity-link intent in the same-host callback URL", () => {
    const callback = appAuthCallbackUrl("customer", "link");
    expect(callback.pathname).toBe("/auth/callback");
    expect(callback.searchParams.get("intent")).toBe("link");
  });

  it("keeps local development callbacks on localhost", () => {
    setBrowserLocation("localhost", "http://localhost:3000");

    expect(appAuthCallbackUrl("vendor").toString())
      .toBe("http://localhost:3000/auth/callback/vendor");
  });
});
