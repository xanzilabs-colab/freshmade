import { afterEach, describe, expect, it, vi } from "vitest";
import { isFcmConfigured, isInvalidFcmToken } from "../../src/lib/fcm";

afterEach(() => vi.unstubAllEnvs());

describe("FCM configuration", () => {
  it("only enables native push for a parseable service account", () => {
    vi.stubEnv("FCM_SERVICE_ACCOUNT_JSON", "");
    expect(isFcmConfigured()).toBe(false);

    vi.stubEnv("FCM_SERVICE_ACCOUNT_JSON", JSON.stringify({
      project_id: "fetcha-test",
      client_email: "push@fetcha-test.iam.gserviceaccount.com",
      private_key: "not-used-in-this-test",
    }));
    expect(isFcmConfigured()).toBe(true);
  });

  it("recognizes only invalid or expired FCM token errors", () => {
    expect(isInvalidFcmToken({ code: "messaging/registration-token-not-registered" })).toBe(true);
    expect(isInvalidFcmToken({ code: "messaging/invalid-registration-token" })).toBe(true);
    expect(isInvalidFcmToken({ code: "messaging/internal-error" })).toBe(false);
    expect(isInvalidFcmToken(new Error("not an FCM token error"))).toBe(false);
  });
});
