import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { isNativePlatform } = vi.hoisted(() => ({ isNativePlatform: vi.fn(() => false) }));
vi.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform } }));

import { appAuthCallbackUrl } from "@/lib/supabase/auth-callback-url";

const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");

function setBrowserLocation(hostname: string, origin: string) {
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { location: { hostname, origin } },
  });
}

afterEach(() => {
  if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
  else Reflect.deleteProperty(globalThis, "window");
  if (originalNavigator) Object.defineProperty(globalThis, "navigator", originalNavigator);
  else Reflect.deleteProperty(globalThis, "navigator");
});

beforeEach(() => {
  isNativePlatform.mockReturnValue(false);
  setBrowserLocation("vendor.getfetcha.co.za", "https://vendor.getfetcha.co.za");
});

describe("appAuthCallbackUrl", () => {
  it("returns email and OAuth callbacks to the matching vendor app host", () => {
    expect(appAuthCallbackUrl("vendor").toString())
      .toBe("https://vendor.getfetcha.co.za/auth/callback?app=vendor");
  });

  it("marks native callbacks for the app-link handoff", () => {
    isNativePlatform.mockReturnValue(true);
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: { userAgent: "FetchaNative/vendor" },
    });

    expect(appAuthCallbackUrl("vendor").toString())
      .toBe("https://vendor.getfetcha.co.za/auth/callback?app=vendor&native=1");
  });
});
