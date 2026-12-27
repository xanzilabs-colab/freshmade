import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generateKeyPairSync } from "node:crypto";

const mocks = vi.hoisted(() => ({
  cert: vi.fn(),
  getApps: vi.fn(),
  getMessaging: vi.fn(),
  initializeApp: vi.fn(),
  send: vi.fn(),
  sendEachForMulticast: vi.fn(),
}));

vi.mock("firebase-admin/app", () => ({
  cert: mocks.cert,
  getApps: mocks.getApps,
  initializeApp: mocks.initializeApp,
}));
vi.mock("firebase-admin/messaging", () => ({ getMessaging: mocks.getMessaging }));

import { sendFcmBatch, sendFcmNotification } from "@/lib/fcm";

const { privateKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});

const message = { title: "Order update", body: "Your order is ready.", url: "/orders" };

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_FIREBASE_CONFIG", JSON.stringify({ projectId: "fetcha-test" }));
  vi.stubEnv("FIREBASE_PROJECT_ID", "fetcha-test");
  vi.stubEnv("FIREBASE_CLIENT_EMAIL", "push@fetcha-test.iam.gserviceaccount.com");
  vi.stubEnv("FIREBASE_PRIVATE_KEY", privateKey);
  mocks.cert.mockReturnValue({});
  mocks.getApps.mockReturnValue([]);
  mocks.initializeApp.mockReturnValue({ name: "fetcha-notifications" });
  mocks.getMessaging.mockReturnValue({
    send: mocks.send,
    sendEachForMulticast: mocks.sendEachForMulticast,
  });
  mocks.send.mockResolvedValue("test-message-id");
  mocks.sendEachForMulticast.mockResolvedValue({
    successCount: 1,
    failureCount: 0,
    responses: [{ success: true }],
  });
});

afterEach(() => vi.unstubAllEnvs());

describe("FCM Android notification payload", () => {
  const expectedAndroid = {
    priority: "high",
    notification: expect.objectContaining({
      channelId: "fetcha_alerts_v2",
      priority: "max",
      defaultSound: true,
      defaultVibrateTimings: true,
    }),
  };
  const expectedNotification = { title: message.title, body: message.body };

  it("uses a visible high-priority notification for single-token sends", async () => {
    await sendFcmNotification("device-token", message);

    expect(mocks.send).toHaveBeenCalledWith(expect.objectContaining({
      token: "device-token",
      notification: expectedNotification,
      android: expectedAndroid,
    }));
  });

  it("uses the same visible notification for multicast sends", async () => {
    await sendFcmBatch(["device-token"], message);

    expect(mocks.sendEachForMulticast).toHaveBeenCalledWith(expect.objectContaining({
      tokens: ["device-token"],
      notification: expectedNotification,
      android: expectedAndroid,
    }));
  });
});
