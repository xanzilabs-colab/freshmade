import { afterEach, describe, expect, it, vi } from "vitest";
import { generateKeyPairSync } from "node:crypto";
import { isFcmConfigured, isInvalidFcmToken } from "../../src/lib/fcm";

afterEach(() => vi.unstubAllEnvs());

describe("FCM configuration", () => {
  const { privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
    publicKeyEncoding: { type: "spki", format: "pem" },
  });
  const validAccount = {
    project_id: "fetcha-test",
    client_email: "push@fetcha-test.iam.gserviceaccount.com",
    private_key: privateKey,
  };

  it("enables push only for valid credentials matching the web Firebase project", () => {
    vi.stubEnv("NEXT_PUBLIC_FIREBASE_CONFIG", JSON.stringify({ projectId: "fetcha-test" }));
    vi.stubEnv("FCM_SERVICE_ACCOUNT_JSON", "");
    vi.stubEnv("FIREBASE_PROJECT_ID", "");
    vi.stubEnv("FIREBASE_CLIENT_EMAIL", "");
    vi.stubEnv("FIREBASE_PRIVATE_KEY", "");
    expect(isFcmConfigured("fetcha-test")).toBe(false);

    vi.stubEnv("FIREBASE_PROJECT_ID", "fetcha-test");
    vi.stubEnv("FIREBASE_CLIENT_EMAIL", "push@fetcha-test.iam.gserviceaccount.com");
    vi.stubEnv("FIREBASE_PRIVATE_KEY", privateKey.replace(/\n/g, "\\n"));
    expect(isFcmConfigured("fetcha-test")).toBe(true);

    vi.stubEnv("FIREBASE_PROJECT_ID", "another-project");
    expect(isFcmConfigured("fetcha-test")).toBe(false);
  });

  it("falls back to a valid JSON service account when individual credentials are invalid", () => {
    vi.stubEnv("NEXT_PUBLIC_FIREBASE_CONFIG", JSON.stringify({ projectId: "fetcha-test" }));
    vi.stubEnv("FIREBASE_PROJECT_ID", "fetcha-test");
    vi.stubEnv("FIREBASE_CLIENT_EMAIL", "push@fetcha-test.iam.gserviceaccount.com");
    vi.stubEnv("FIREBASE_PRIVATE_KEY", "not-a-private-key");
    vi.stubEnv("FCM_SERVICE_ACCOUNT_JSON", JSON.stringify(validAccount));

    expect(isFcmConfigured("fetcha-test")).toBe(true);
  });

  it("rejects malformed keys and mismatched JSON service-account projects", () => {
    vi.stubEnv("NEXT_PUBLIC_FIREBASE_CONFIG", JSON.stringify({ projectId: "fetcha-test" }));
    vi.stubEnv("FIREBASE_PROJECT_ID", "");
    vi.stubEnv("FIREBASE_CLIENT_EMAIL", "");
    vi.stubEnv("FIREBASE_PRIVATE_KEY", "");
    vi.stubEnv("FCM_SERVICE_ACCOUNT_JSON", JSON.stringify({ ...validAccount, private_key: "not-a-private-key" }));
    expect(isFcmConfigured("fetcha-test")).toBe(false);

    vi.stubEnv("FCM_SERVICE_ACCOUNT_JSON", JSON.stringify({ ...validAccount, project_id: "another-project" }));
    expect(isFcmConfigured("fetcha-test")).toBe(false);
  });

  it("recognizes only invalid or expired FCM token errors", () => {
    expect(isInvalidFcmToken({ code: "messaging/registration-token-not-registered" })).toBe(true);
    expect(isInvalidFcmToken({ code: "messaging/invalid-registration-token" })).toBe(true);
    expect(isInvalidFcmToken({ code: "messaging/internal-error" })).toBe(false);
    expect(isInvalidFcmToken(new Error("not an FCM token error"))).toBe(false);
  });
});
