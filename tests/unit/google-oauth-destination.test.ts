import { describe, expect, it } from "vitest";
import { getGoogleOAuthDestination } from "@/lib/supabase/google-oauth-destination";

describe("Google OAuth destination", () => {
  it("returns each app's own landing route for a matching account", () => {
    expect(getGoogleOAuthDestination("customer", "customer")).toEqual({ kind: "success", destination: "/orders" });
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
