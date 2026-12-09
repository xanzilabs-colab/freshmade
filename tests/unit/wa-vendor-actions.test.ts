import { beforeEach, describe, expect, it, vi } from "vitest";
import { handleInbound } from "@/lib/wa/bot/engine";

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  maybeSingle: vi.fn(),
  insert: vi.fn(),
  upsert: vi.fn(),
  send: vi.fn(),
  vendorAccept: vi.fn(),
  transitionOrder: vi.fn(),
  currentTable: "",
  order: {} as Record<string, unknown>,
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: () => ({ from: mocks.from }),
}));
vi.mock("@/lib/wa/zernio", () => ({
  zernioProvider: { send: mocks.send, downloadMedia: vi.fn() },
}));
vi.mock("@/lib/orders", () => ({
  vendorAccept: mocks.vendorAccept,
  transitionOrder: mocks.transitionOrder,
}));

const vendor = {
  id: "vendor-1",
  status: "active",
  is_checked_in: true,
  business_name: "Test Kitchen",
  compliance_documents_due_at: null,
  default_prep_minutes: 20,
};
const orderId = "order-1";
const inbound = {
  messageId: "button-message-1",
  from: "+27820000000",
  timestamp: Math.floor(Date.now() / 1000),
  kind: "button" as const,
};

beforeEach(() => {
  const query = {
    select: mocks.select,
    eq: mocks.eq,
    maybeSingle: mocks.maybeSingle,
    insert: mocks.insert,
    upsert: mocks.upsert,
  };
  mocks.from.mockImplementation((table: string) => {
    mocks.currentTable = table;
    return query;
  });
  mocks.select.mockReturnValue(query);
  mocks.eq.mockReturnValue(query);
  mocks.insert.mockResolvedValue({ error: null });
  mocks.upsert.mockResolvedValue({ error: null });
  mocks.maybeSingle.mockImplementation(async () => ({
    data: mocks.currentTable === "vendors" ? vendor : mocks.order,
    error: null,
  }));
  mocks.send.mockResolvedValue({ id: "reply-message-1" });
  mocks.vendorAccept.mockResolvedValue({ status: "preparing" });
  mocks.transitionOrder.mockResolvedValue({});
  mocks.order = {
    id: orderId,
    number: 42,
    vendor_id: vendor.id,
    status: "awaiting_vendor",
    fulfilment: "delivery",
    is_immediate: false,
    total_cents: 5000,
    order_items: [{ name_snapshot: "Scones", quantity: 1 }],
  };
  vi.clearAllMocks();
});

describe("WhatsApp vendor interactive order actions", () => {
  it("processes Accept by button ID even when Zernio also provides the button label as text", async () => {
    await handleInbound({
      ...inbound,
      text: "Accept",
      replyId: `ord:acc:${orderId}`,
    });

    expect(mocks.vendorAccept).toHaveBeenCalledWith(orderId, vendor.id, vendor.default_prep_minutes);
    expect(mocks.send).toHaveBeenCalledWith(
      inbound.from,
      expect.objectContaining({
        type: "buttons",
        buttons: [expect.objectContaining({ id: `ord:rdy:${orderId}` })],
      }),
      inbound.messageId,
    );
  });

  it("processes Collected by button ID instead of treating its label as a typed command", async () => {
    mocks.order.status = "ready";
    mocks.order.fulfilment = "collection";

    await handleInbound({
      ...inbound,
      text: "Collected",
      replyId: `ord:col:${orderId}`,
    });

    expect(mocks.transitionOrder).toHaveBeenCalledWith({
      orderId,
      to: "collected",
      actor: { role: "vendor", vendorId: vendor.id },
    });
    expect(mocks.send).toHaveBeenCalledWith(
      inbound.from,
      expect.objectContaining({ type: "text", body: expect.stringContaining("marked collected") }),
      inbound.messageId,
    );
  });
});
