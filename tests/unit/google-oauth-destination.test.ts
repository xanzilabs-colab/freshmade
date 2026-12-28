import { describe, expect, it } from "vitest";
import {
  getGoogleOAuthAppFromCallbackPath,
  getGoogleOAuthDestination,
  resolveGoogleOAuthApp,
} from "@/lib/supabase/google-oauth-destination";

describe("Google OAuth destination", () => {
  it("uses the pending app cookie when the callback URL loses its app query", () => {
    expect(resolveGoogleOAuthApp(null, "vendor", "itsfreshmade.vercel.app")).toBe("vendor");
    expect(resolveGoogleOAuthApp(null, "driver", "itsfreshmade.vercel.app")).toBe("driver");
  });

  it("prefers the app host over query or cookie state", () => {
    expect(resolveGoogleOAuthApp("driver", "vendor", "vendor.getfetcha.co.za")).toBe("vendor");
    expect(resolveGoogleOAuthApp(null, null, "driver.getfetcha.co.za")).toBe("driver");
  });

  it("uses an explicit role only on generic preview hosts", () => {
    expect(resolveGoogleOAuthApp("driver", "vendor", "itsfreshmade.vercel.app")).toBe("driver");
  });

  it("recovers the initiating app from the callback path", () => {
    expect(getGoogleOAuthAppFromCallbackPath("/auth/callback/vendor")).toBe("vendor");
    expect(getGoogleOAuthAppFromCallbackPath("/auth/callback/driver")).toBe("driver");
    expect(getGoogleOAuthAppFromCallbackPath("/auth/callback/unknown")).toBeNull();
  });

  it("returns each app's own landing route for a matching account", () => {
    expect(getGoogleOAuthDestination("customer", "customer")).toEqual({ kind: "success", destination: "/order" });
    expect(getGoogleOAuthDestination("vendor", "vendor")).toEqual({ kind: "success", destination: "/vendor" });
    expect(getGoogleOAuthDestination("driver", "driver")).toEqual({ kind: "success", destination: "/driver" });
  });

  it("keeps customer Google signups in the selected vendor or driver app", () => {
    expect(getGoogleOAuthDestination("vendor", "customer")).toEqual({ kind: "success", destination: "/vendor/google-signup" });
    expect(getGoogleOAuthDestination("driver", "customer")).toEqual({ kind: "success", destination: "/driver/apply" });
  });

  it("returns a linked customer to profile and refuses cross-role accounts", () => {
    expect(getGoogleOAuthDestination("customer", "customer", "link")).toEqual({ kind: "success", destination: "/account/profile" });
    expect(getGoogleOAuthDestination("customer", "vendor")).toEqual({ kind: "forbidden" });
    expect(getGoogleOAuthDestination("vendor", "driver")).toEqual({ kind: "forbidden" });
    expect(getGoogleOAuthDestination("customer", "admin")).toEqual({ kind: "disabled" });
  });
});
