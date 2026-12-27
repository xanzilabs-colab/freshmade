import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { isNativePlatform } = vi.hoisted(() => ({ isNativePlatform: vi.fn(() => false) }));
vi.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform } }));

import { appAuthCallbackUrl } from "@/lib/supabase/auth-callback-url";

const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
const originalDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
let browserCookies: string[] = [];

function setBrowserLocation(hostname: string, origin: string) {
  browserCookies = [];
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { location: { hostname, origin, protocol: new URL(origin).protocol } },
  });
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: {
      get cookie() {
        return browserCookies.join("; ");
      },
      set cookie(value: string) {
        browserCookies.push(value);
      },
    },
  });
}

afterEach(() => {
  if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
  else Reflect.deleteProperty(globalThis, "window");
  if (originalNavigator) Object.defineProperty(globalThis, "navigator", originalNavigator);
  else Reflect.deleteProperty(globalThis, "navigator");
  if (originalDocument) Object.defineProperty(globalThis, "document", originalDocument);
  else Reflect.deleteProperty(globalThis, "document");
});

beforeEach(() => {
  isNativePlatform.mockReturnValue(false);
  setBrowserLocation("vendor.getfetcha.co.za", "https://vendor.getfetcha.co.za");
});

describe("appAuthCallbackUrl", () => {
  it("returns email and OAuth callbacks to the matching vendor app host", () => {
    expect(appAuthCallbackUrl("vendor").toString())
      .toBe("https://vendor.getfetcha.co.za/auth/callback/vendor");
    expect(document.cookie).toContain("fetcha-auth-app=vendor");
    expect(document.cookie).toContain("Domain=.getfetcha.co.za");
  });

  it("keeps legacy vendor callbacks on the initiating host", () => {
    setBrowserLocation("vendor.freshamade.co.za", "https://vendor.freshamade.co.za");

    expect(appAuthCallbackUrl("vendor").toString())
      .toBe("https://vendor.freshamade.co.za/auth/callback/vendor");
  });

  it("encodes the app role in the callback path on preview hosts", () => {
    setBrowserLocation("itsfreshmade.vercel.app", "https://itsfreshmade.vercel.app");

    expect(appAuthCallbackUrl("customer").toString())
      .toBe("https://itsfreshmade.vercel.app/auth/callback/customer");
    expect(document.cookie).toContain("fetcha-auth-app=customer");
    expect(document.cookie).not.toContain("Domain=");
  });

  it("marks native callbacks for the app-link handoff", () => {
    isNativePlatform.mockReturnValue(true);
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: { userAgent: "FetchaNative/vendor" },
    });

    expect(appAuthCallbackUrl("vendor").toString())
      .toBe("https://vendor.getfetcha.co.za/auth/callback/vendor?native=1");
  });

  it("recognizes a role-specific native WebView even when Capacitor reports web", () => {
    isNativePlatform.mockReturnValue(false);
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: { userAgent: "Mozilla/5.0 FetchaNative/vendor" },
    });

    expect(appAuthCallbackUrl("vendor").toString())
      .toBe("https://vendor.getfetcha.co.za/auth/callback/vendor?native=1");
  });

  it("infers the native app from its host when the native user agent is absent", () => {
    isNativePlatform.mockReturnValue(true);
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: { userAgent: "Mozilla/5.0" },
    });

    expect(appAuthCallbackUrl("vendor").toString())
      .toBe("https://vendor.getfetcha.co.za/auth/callback/vendor?native=1");
  });

  it("preserves identity-link intent in a short-lived routing cookie", () => {
    expect(appAuthCallbackUrl("customer", "link").searchParams.get("intent")).toBe("link");
    expect(document.cookie).toContain("fetcha-auth-intent=link");
  });
});
