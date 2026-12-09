import { describe, expect, it } from "vitest";
import { getVapidConfig, isSupportedPushEndpoint } from "./vapid";

describe("getVapidConfig", () => {
  it("does not report push as configured when the private key is missing", () => {
    expect(getVapidConfig({ NEXT_PUBLIC_VAPID_PUBLIC_KEY: " public " })).toMatchObject({
      publicKey: "public",
      privateKey: null,
      configured: false,
    });
  });

  it("trims both keys and reports a complete key pair", () => {
    expect(getVapidConfig({
      NEXT_PUBLIC_VAPID_PUBLIC_KEY: " public ",
      VAPID_PRIVATE_KEY: " private ",
      VAPID_SUBJECT: " mailto:test@example.com ",
    })).toEqual({
      publicKey: "public",
      privateKey: "private",
      subject: "mailto:test@example.com",
      configured: true,
    });
  });

  it("accepts known browser push services and rejects untrusted endpoints", () => {
    expect(isSupportedPushEndpoint("https://fcm.googleapis.com/fcm/send/example")).toBe(true);
    expect(isSupportedPushEndpoint("https://web.push.apple.com/example")).toBe(true);
    expect(isSupportedPushEndpoint("http://localhost:3000/internal")).toBe(false);
    expect(isSupportedPushEndpoint("https://example.com/push")).toBe(false);
  });
});
