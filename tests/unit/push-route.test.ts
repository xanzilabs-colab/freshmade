import { beforeEach, describe, expect, it, vi } from "vitest";

const { sendPushToUserDevices } = vi.hoisted(() => ({ sendPushToUserDevices: vi.fn() }));
vi.mock("@/lib/send-push", () => ({ sendPushToUserDevices }));

import { POST } from "@/app/api/push/route";

const secret = "test-push-secret-with-at-least-32-characters";

beforeEach(() => {
  vi.stubEnv("PUSH_SECRET", secret);
  sendPushToUserDevices.mockReset();
});

describe("server push endpoint", () => {
  it("reports an explicit error when the user has no registered push devices", async () => {
    sendPushToUserDevices.mockResolvedValue({ total: 0, sent: 0, failed: 0, invalidRemoved: 0, status: "no_tokens" });

    const response = await POST(new Request("https://fetcha.invalid/api/push", {
      method: "POST",
      headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
      body: JSON.stringify({
        userId: "50ebb704-c2ba-4acb-8d3a-ad6b6b65d649",
        title: "Test",
        body: "Test notification",
        url: "/account",
      }),
    }));

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: "No push subscriptions or Firebase tokens are registered for this user.",
      total: 0,
      sent: 0,
    });
  });

  it("returns an error when no notification was accepted for delivery", async () => {
    sendPushToUserDevices.mockResolvedValue({ total: 1, sent: 0, failed: 1, invalidRemoved: 0, status: "failure" });

    const response = await POST(new Request("https://fetcha.invalid/api/push", {
      method: "POST",
      headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
      body: JSON.stringify({
        userId: "50ebb704-c2ba-4acb-8d3a-ad6b6b65d649",
        title: "Test",
        body: "Test notification",
        url: "/account",
      }),
    }));

    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({
      error: "No push notification was accepted for delivery.",
      total: 1,
      failed: 1,
    });
  });
});
