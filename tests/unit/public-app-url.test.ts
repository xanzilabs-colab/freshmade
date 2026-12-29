import { describe, expect, it } from "vitest";
import { publicAdminUrl, publicAppUrl, publicDriverUrl } from "@/lib/public-app-url";

describe("public app URLs", () => {
  it("uses the configured public and portal hostnames", () => {
    expect(publicAppUrl("/#/terms")).toBe("https://getfetcha.co.za/#/terms");
    expect(publicDriverUrl("/driver/account")).toBe("https://driver.getfetcha.co.za/driver/account");
    expect(publicAdminUrl("/admin/support/ticket-1")).toBe("https://admin.getfetcha.co.za/admin/support/ticket-1");
  });
});
