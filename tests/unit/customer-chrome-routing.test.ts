import { describe, expect, it } from "vitest";
import {
  isAuthenticationRoute,
  shouldRenderCustomerChrome,
  shouldShowCustomerServiceStatus,
} from "@/lib/customer-chrome-routing";

describe("customer chrome route gating", () => {
  it.each(["/auth/google/complete", "/auth/native-oauth-callback", "/vendor/login", "/driver/login", "/admin/login", "/api/customer/session"])(
    "does not mount customer chrome on %s",
    (path) => {
      expect(shouldRenderCustomerChrome(path)).toBe(false);
    },
  );

  it("keeps customer chrome on customer pages", () => {
    expect(shouldRenderCustomerChrome("/order")).toBe(true);
    expect(shouldRenderCustomerChrome("/account/sign-in")).toBe(true);
    expect(shouldRenderCustomerChrome("/vendorish")).toBe(true);
  });

  it.each(["/vendor/login", "/driver/login", "/driver/apply", "/admin/login", "/account/sign-in", "/account/sign-up"])(
    "does not show the customer service banner on %s",
    (path) => {
      expect(shouldShowCustomerServiceStatus(path)).toBe(false);
    },
  );

  it.each(["/vendor/login", "/vendor/google-signup", "/driver/login", "/driver/apply", "/account/sign-in", "/account/sign-up"])(
    "identifies %s as an authentication route",
    (path) => {
      expect(isAuthenticationRoute(path)).toBe(true);
    },
  );

  it("keeps the customer service banner on browsing pages", () => {
    expect(shouldShowCustomerServiceStatus("/order")).toBe(true);
    expect(shouldShowCustomerServiceStatus("/browse")).toBe(true);
    expect(shouldShowCustomerServiceStatus("/account/favourites")).toBe(true);
  });
});
