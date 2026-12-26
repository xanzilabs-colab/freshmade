import { afterEach, describe, expect, it, vi } from "vitest";
import { isIosDevice, isStandaloneWebApp } from "@/lib/device-platform";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("device platform detection", () => {
  it("recognizes iPhone browsers", () => {
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (iPhone)", platform: "iPhone", maxTouchPoints: 1 });

    expect(isIosDevice()).toBe(true);
  });

  it("recognizes iPadOS browsers reporting a Mac platform", () => {
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0", platform: "MacIntel", maxTouchPoints: 5 });

    expect(isIosDevice()).toBe(true);
  });

  it("recognizes standalone display mode", () => {
    vi.stubGlobal("window", { matchMedia: vi.fn().mockReturnValue({ matches: true }) });
    vi.stubGlobal("navigator", {});

    expect(isStandaloneWebApp()).toBe(true);
  });

  it("recognizes Safari's standalone mode flag", () => {
    vi.stubGlobal("window", { matchMedia: vi.fn().mockReturnValue({ matches: false }) });
    vi.stubGlobal("navigator", { standalone: true });

    expect(isStandaloneWebApp()).toBe(true);
  });
});
