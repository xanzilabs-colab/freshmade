import { describe, expect, it } from "vitest";
import { getNativeAppForPath, getNativeAppForRequest } from "@/lib/native-app-routing";
import appConfig from "../../config/fetcha-apps.json";

const customerApp = appConfig.androidApps.find((app) => app.role === "customer");
if (!customerApp) throw new Error("Missing customer app fixture.");

describe("native app routing", () => {
  it("prefers the portal hostname over a conflicting app user-agent", () => {
    expect(getNativeAppForRequest("driver.getfetcha.co.za", "FetchaNative/customer")?.role).toBe("driver");
    expect(getNativeAppForRequest("vendor.getfetcha.co.za", "FetchaNative/customer")?.role).toBe("vendor");
  });

  it("routes an app path to that app instead of the current app home", () => {
    expect(getNativeAppForPath("/driver", customerApp).role).toBe("driver");
    expect(getNativeAppForPath("/vendor/login", customerApp).role).toBe("vendor");
    expect(getNativeAppForPath("/order", customerApp).role).toBe("customer");
  });
});
