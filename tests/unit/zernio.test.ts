import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getZernioWhatsAppAccountId } from "@/lib/wa/zernio-client";
import { zernioProvider } from "@/lib/wa/zernio";
import { sendWa } from "@/lib/wa/send";
import type { WaIn } from "@/lib/wa/types";

const mocks = vi.hoisted(() => ({
  supabaseAdmin: vi.fn(),
  from: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  maybeSingle: vi.fn(),
  upsert: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: mocks.supabaseAdmin }));

const previousApiKey = process.env.ZERNIO_API_KEY;

beforeEach(() => {
  process.env.ZERNIO_API_KEY = "test-zernio-key";
  const query = { select: mocks.select, eq: mocks.eq, maybeSingle: mocks.maybeSingle, upsert: mocks.upsert };
  mocks.select.mockReturnValue(query);
  mocks.eq.mockReturnValue(query);
  mocks.maybeSingle.mockResolvedValue({ data: { conversation_id: "conversation-1" }, error: null });
  mocks.upsert.mockResolvedValue({ error: null });
  mocks.from.mockReturnValue(query);
  mocks.supabaseAdmin.mockReturnValue({ from: mocks.from });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  if (previousApiKey === undefined) delete process.env.ZERNIO_API_KEY;
  else process.env.ZERNIO_API_KEY = previousApiKey;
});

describe("Zernio WhatsApp integration", () => {
  it("requires one connected WhatsApp account and sends documented reply-button payloads", async () => {
    const accountResponses = [
      { accounts: [] },
      { accounts: [{ _id: "one", platform: "whatsapp" }, { _id: "two", platform: "whatsapp" }] },
      { accounts: [{ _id: "account-1", platform: "whatsapp" }] },
    ];
    const requests: { url: string; options?: RequestInit }[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      requests.push({ url, options: init });
      if (url.includes("/accounts?")) {
        return new Response(JSON.stringify(accountResponses.shift()), { status: 200 });
      }
      if (url.endsWith("/inbox/conversations")) {
        return new Response(JSON.stringify({ data: { messageId: "wamid-template", conversationId: "conversation-2" } }), { status: 200 });
      }
      if (url.endsWith("/conversations/conversation-1/messages")) {
        return new Response(JSON.stringify({ data: { messageId: "wamid-1" } }), { status: 200 });
      }
      throw new Error(`Unexpected Zernio request: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(getZernioWhatsAppAccountId()).rejects.toThrow("No connected WhatsApp account");
    await expect(getZernioWhatsAppAccountId()).rejects.toThrow("requires exactly one");
    const result = await zernioProvider.send("+27820000000", {
      type: "buttons",
      body: "New order",
      buttons: [{ id: "accept-1", title: "Accept" }],
    }, "outbox-item-1");

    expect(result).toEqual({ id: "wamid-1" });
    const options = requests[3].options;
    expect(new Headers(options?.headers).get("Authorization")).toBe("Bearer test-zernio-key");
    expect(new Headers(options?.headers).get("Idempotency-Key")).toBe("outbox-item-1");
    expect(JSON.parse(String(options?.body))).toEqual({
      accountId: "account-1",
      message: "New order",
      buttons: [{ type: "postback", title: "Accept", payload: "accept-1" }],
    });

    mocks.maybeSingle.mockResolvedValue({
      data: { last_inbound_at: new Date().toISOString(), conversation_id: null },
      error: null,
    });
    const templateResult = await sendWa(
      "+27820000000",
      { type: "text", body: "Your FreshMade sign-in code is 123456." },
      { name: "login_code", vars: ["123456"] },
      "login-code-row",
    );
    expect(templateResult).toEqual({ id: "wamid-template" });
    expect(JSON.parse(String(requests[4].options?.body))).toMatchObject({
      accountId: "account-1",
      participantId: "27820000000",
      templateName: "login_code",
      templateLanguage: "en",
      templateParams: ["123456"],
    });
    expect(mocks.upsert).toHaveBeenCalledWith(
      { phone_e164: "+27820000000", conversation_id: "conversation-2" },
      { onConflict: "phone_e164" },
    );

    mocks.maybeSingle.mockResolvedValue({ data: { conversation_id: "conversation-1" }, error: null });
    await zernioProvider.send("+27820000000", {
      type: "image",
      url: "https://freshamade.co.za/menu.jpg",
      caption: "Menu",
    }, "image-outbox-item");
    expect(JSON.parse(String(requests[5].options?.body))).toMatchObject({
      accountId: "account-1",
      attachmentUrl: "https://freshamade.co.za/menu.jpg",
      attachmentType: "image",
      message: "Menu",
    });
  });

  it("tries a normal vendor message first, then uses its approved template when WhatsApp says the window expired", async () => {
    mocks.maybeSingle.mockResolvedValue({
      data: { last_inbound_at: new Date().toISOString(), conversation_id: "conversation-1" },
      error: null,
    });
    const requests: { url: string; options?: RequestInit }[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      requests.push({ url, options: init });
      if (url.endsWith("/conversations/conversation-1/messages")) {
        return new Response(JSON.stringify({ error: { code: 131047, message: "Outside the 24-hour messaging window." } }), { status: 400 });
      }
      if (url.endsWith("/inbox/conversations")) {
        return new Response(JSON.stringify({ data: { messageId: "wamid-template", conversationId: "conversation-2" } }), { status: 200 });
      }
      if (url.includes("/accounts?")) {
        return new Response(JSON.stringify({ accounts: [{ _id: "account-1", platform: "whatsapp" }] }), { status: 200 });
      }
      throw new Error(`Unexpected Zernio request: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(sendWa(
      "+27820000000",
      { type: "text", body: "New order #42. Reply ORDERS to manage it." },
      { name: "vendor_new_order", vars: ["42", "2", "95"] },
      "vendor-order-42",
    )).resolves.toEqual({ id: "wamid-template" });

    expect(requests.map(({ url }) => new URL(url).pathname)).toEqual([
      "/api/v1/inbox/conversations/conversation-1/messages",
      "/api/v1/inbox/conversations",
    ]);
    expect(JSON.parse(String(requests[0].options?.body))).toMatchObject({
      accountId: "account-1",
      message: "New order #42. Reply ORDERS to manage it.",
    });
    expect(JSON.parse(String(requests[1].options?.body))).toMatchObject({
      accountId: "account-1",
      templateName: "vendor_new_order",
      templateLanguage: "en",
      templateParams: ["42", "2", "95"],
    });
  });

  it("uses the vendor order template after any failed in-window interactive send", async () => {
    mocks.maybeSingle.mockResolvedValue({
      data: { last_inbound_at: new Date().toISOString(), conversation_id: "conversation-1" },
      error: null,
    });
    const requests: { url: string; options?: RequestInit }[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      requests.push({ url, options: init });
      if (url.endsWith("/conversations/conversation-1/messages")) {
        return new Response(JSON.stringify({ error: "Temporary Zernio outage." }), { status: 500 });
      }
      if (url.includes("/accounts?")) {
        return new Response(JSON.stringify({ accounts: [{ _id: "account-1", platform: "whatsapp" }] }), { status: 200 });
      }
      if (url.endsWith("/inbox/conversations")) {
        return new Response(JSON.stringify({ data: { messageId: "wamid-template", conversationId: "conversation-2" } }), { status: 200 });
      }
      throw new Error(`Unexpected Zernio request: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(sendWa(
      "+27820000000",
      { type: "text", body: "New order #42." },
      { name: "vendor_new_order", vars: ["42", "2", "95"] },
      "vendor-order-42",
      { fallbackOnAnySendError: true },
    )).resolves.toEqual({ id: "wamid-template" });
    expect(requests.filter(({ url }) => !url.includes("/accounts?")).map(({ url }) => new URL(url).pathname)).toEqual([
      "/api/v1/inbox/conversations/conversation-1/messages",
      "/api/v1/inbox/conversations",
    ]);
    const templateRequest = requests.find(({ url }) => url.endsWith("/inbox/conversations"));
    expect(JSON.parse(String(templateRequest?.options?.body))).toMatchObject({
      templateName: "vendor_new_order",
      templateLanguage: "en",
      templateParams: ["42", "2", "95"],
    });
  });

  it("keeps other templated WhatsApp sends from falling back on unrelated errors", async () => {
    mocks.maybeSingle.mockResolvedValue({
      data: { last_inbound_at: new Date().toISOString(), conversation_id: "conversation-1" },
      error: null,
    });
    const requests: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      requests.push(url);
      if (url.endsWith("/conversations/conversation-1/messages")) {
        return new Response(JSON.stringify({ error: "Temporary Zernio outage." }), { status: 500 });
      }
      if (url.includes("/accounts?")) {
        return new Response(JSON.stringify({ accounts: [{ _id: "account-1", platform: "whatsapp" }] }), { status: 200 });
      }
      throw new Error(`Unexpected Zernio request: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(sendWa(
      "+27820000000",
      { type: "text", body: "Your order is ready." },
      { name: "customer_order_ready", vars: ["Customer", "#42", "1234"] },
      "customer-ready-42",
    )).rejects.toThrow("Temporary Zernio outage");
    expect(requests.some((url) => url.endsWith("/inbox/conversations"))).toBe(false);
  });

  it("does not interpret a WhatsApp business-scoped sender ID as a phone number", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const messages = zernioProvider.parseWebhook(JSON.stringify({
      event: "message.received",
      timestamp: "2026-01-01T00:00:00.000Z",
      message: {
        platform: "whatsapp",
        id: "zernio-message-1",
        sender: { id: "27820000000" },
        text: "Hello",
      },
    }));

    expect(messages).toEqual([]);
    expect(error).toHaveBeenCalledWith(expect.stringContaining("business-scoped IDs"));
    error.mockRestore();
  });

  it("downloads WhatsApp media only from the authenticated Zernio media endpoint", async () => {
    let mediaRequest: { url: string; options?: RequestInit } | undefined;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      mediaRequest = { url: String(input), options: init };
      return new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: { "content-type": "application/pdf" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const media = await zernioProvider.downloadMedia({
      mediaUrl: "/v1/whatsapp/media/media-1",
      mime: "application/pdf",
    } as WaIn);

    expect(media.buffer).toEqual(Buffer.from([1, 2, 3]));
    expect(mediaRequest?.url).toBe("https://zernio.com/api/v1/whatsapp/media/media-1");
    expect(new Headers(mediaRequest?.options?.headers).get("Authorization")).toBe("Bearer test-zernio-key");

    await expect(zernioProvider.downloadMedia({
      mediaUrl: "https://attacker.example/file",
      mime: "application/pdf",
    } as WaIn)).rejects.toThrow("invalid WhatsApp media URL");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
