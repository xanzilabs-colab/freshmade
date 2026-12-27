import { describe, expect, it } from "vitest";
import { shouldRenderCustomerChrome } from "@/lib/customer-chrome-routing";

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
});
