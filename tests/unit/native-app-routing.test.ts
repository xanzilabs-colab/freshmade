import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { middleware } from "@/middleware";
import { getNativeAppForPath, getNativeAppForRequest } from "@/lib/native-app-routing";
import appConfig from "../../config/fetcha-apps.json";

const customerApp = appConfig.androidApps.find((app) => app.role === "customer");
if (!customerApp) throw new Error("Missing customer app fixture.");

describe("native app routing", () => {
  it("prefers the native app role over a conflicting portal hostname", () => {
    expect(getNativeAppForRequest("app.getfetcha.co.za", "FetchaNative/vendor")?.role).toBe("vendor");
    expect(getNativeAppForRequest("app.getfetcha.co.za", "FetchaNative/driver")?.role).toBe("driver");
    expect(getNativeAppForRequest("vendor.getfetcha.co.za", "Mozilla/5.0")?.role).toBe("vendor");
  });

  it("routes an app path to that app instead of the current app home", () => {
    expect(getNativeAppForPath("/driver", customerApp).role).toBe("driver");
    expect(getNativeAppForPath("/vendor/login", customerApp).role).toBe("vendor");
    expect(getNativeAppForPath("/order", customerApp).role).toBe("customer");
  });

  it.each([
    ["vendor", "vendor.getfetcha.co.za", "/vendor"],
    ["driver", "driver.getfetcha.co.za", "/driver"],
  ] as const)("redirects the %s app away from the customer order host", async (role, host, startPath) => {
    const request = new NextRequest("https://app.getfetcha.co.za/order", {
      headers: { "user-agent": `FetchaNative/${role}` },
    });

    const response = await middleware(request);

    expect(response.headers.get("location")).toBe(`https://${host}${startPath}`);
  });
});
