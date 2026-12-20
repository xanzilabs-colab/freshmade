import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sendWa } from "@/lib/wa/send";

const mocks = vi.hoisted(() => ({
  supabaseAdmin: vi.fn(),
  from: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  maybeSingle: vi.fn(),
  send: vi.fn(),
  sendTemplate: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: mocks.supabaseAdmin }));
vi.mock("@/lib/wa/zernio", () => ({
  zernioProvider: { send: mocks.send, sendTemplate: mocks.sendTemplate },
}));

beforeEach(() => {
  vi.clearAllMocks();
  const query = { select: mocks.select, eq: mocks.eq, maybeSingle: mocks.maybeSingle };
  mocks.select.mockReturnValue(query);
  mocks.eq.mockReturnValue(query);
  mocks.from.mockReturnValue(query);
  mocks.supabaseAdmin.mockReturnValue({ from: mocks.from });
  mocks.maybeSingle.mockResolvedValue({ data: { last_inbound_at: new Date(Date.now() - 23 * 60 * 60 * 1000).toISOString(), conversation_id: "conversation-1" }, error: null });
  mocks.send.mockResolvedValue({ id: "message-1" });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("WhatsApp conversation window", () => {
  it("sends a plain message while the full 24-hour window is still open", async () => {
    await sendWa("+27815918802", { type: "text", body: "Code 123456" });

    expect(mocks.send).toHaveBeenCalledWith("+27815918802", { type: "text", body: "Code 123456" }, undefined);
    expect(mocks.sendTemplate).not.toHaveBeenCalled();
  });

  it("refuses a plain message at or after 24 hours and requests no template", async () => {
    const now = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(now);
    mocks.maybeSingle.mockResolvedValue({ data: { last_inbound_at: new Date(now - 24 * 60 * 60 * 1000).toISOString(), conversation_id: "conversation-1" }, error: null });

    await expect(sendWa("+27815918802", { type: "text", body: "Code 123456" })).rejects.toMatchObject({
      status: 409,
      code: "whatsapp_window_closed",
    });

    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.sendTemplate).not.toHaveBeenCalled();
  });
});
