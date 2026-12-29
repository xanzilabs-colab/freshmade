import { beforeEach, describe, expect, it, vi } from "vitest";
import { handleInbound } from "@/lib/wa/bot/engine";

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  maybeSingle: vi.fn(),
  single: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
  upsert: vi.fn(),
  is: vi.fn(),
  orderBy: vi.fn(),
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
vi.mock("@/lib/slug", () => ({ uniqueVendorSlug: vi.fn(async () => "new-business") }));

const vendor = {
  id: "vendor-1",
  owner_id: "vendor-user",
  slug: "test-kitchen",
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
    single: mocks.single,
    insert: mocks.insert,
    update: mocks.update,
    upsert: mocks.upsert,
    is: mocks.is,
    order: mocks.orderBy,
    then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => Promise.resolve({
      data: mocks.currentTable === "categories" ? [{ id: "category-1", name: "Food", emoji: null }] : null,
      error: null,
    }).then(resolve, reject),
  };
  mocks.from.mockImplementation((table: string) => {
    mocks.currentTable = table;
    return query;
  });
  mocks.select.mockReturnValue(query);
  mocks.eq.mockReturnValue(query);
  mocks.is.mockReturnValue(query);
  mocks.orderBy.mockReturnValue(query);
  mocks.insert.mockResolvedValue({ error: null });
  mocks.update.mockReturnValue(query);
  mocks.upsert.mockResolvedValue({ error: null });
  mocks.single.mockResolvedValue({ data: { id: "new-vendor" }, error: null });
  mocks.maybeSingle.mockImplementation(async () => ({
    data: mocks.currentTable === "vendors" ? vendor : mocks.currentTable === "wa_sessions" ? null : mocks.order,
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
  it("sends every shop card image in both formats from SHARE", async () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://app.getfetcha.co.za";
    await handleInbound({ ...inbound, kind: "text", text: "SHARE" });

    const images = mocks.send.mock.calls
      .map(([to, message]) => ({ to, message }))
      .filter(({ message }) => (message as { type?: string }).type === "image");
    expect(images).toHaveLength(14);
    expect(images[0]).toMatchObject({
      to: inbound.from,
      message: {
        type: "image",
        url: expect.stringContaining("/api/vendors/test-kitchen/share-card?card=spot-split&format=r34"),
      },
    });
    expect(images[13]).toMatchObject({
      message: {
        type: "image",
        url: expect.stringContaining("card=house-dark&format=r916"),
      },
    });
    expect(mocks.send).toHaveBeenLastCalledWith(
      inbound.from,
      expect.objectContaining({ type: "text", body: expect.stringContaining("all 14 shop cards") }),
      `${inbound.messageId}:share:complete`,
    );
  });

  it("includes shop cards and management links in the WhatsApp vendor menu", async () => {
    await handleInbound({ ...inbound, kind: "text", text: "MENU" });

    const sentMenu = mocks.send.mock.calls[0][1] as {
      type: string;
      sections: { rows: { id: string }[] }[];
    };
    expect(sentMenu.type).toBe("list");
    const rows = sentMenu.sections.flatMap((section) => section.rows);
    expect(rows).toEqual(expect.arrayContaining([expect.objectContaining({ id: "m:share" }), expect.objectContaining({ id: "m:catalogue" })]));
    expect(rows).not.toContainEqual(expect.objectContaining({ id: "v:claim" }));
    expect(rows.length).toBeLessThanOrEqual(10);
  });

  it("automatically offers a claim action for an unclaimed WhatsApp vendor", async () => {
    mocks.maybeSingle.mockImplementation(async () => ({
      data: mocks.currentTable === "vendors" ? { ...vendor, owner_id: null } : mocks.currentTable === "wa_sessions" ? null : mocks.order,
      error: null,
    }));

    await handleInbound({ ...inbound, kind: "text", text: "Hello" });

    expect(mocks.send).toHaveBeenLastCalledWith(
      inbound.from,
      expect.objectContaining({
        type: "buttons",
        buttons: [expect.objectContaining({ id: "v:claim", title: "Claim this business" })],
      }),
      inbound.messageId,
    );

    await handleInbound({
      ...inbound,
      messageId: "claim-button-message",
      kind: "button",
      text: "Claim this business",
      replyId: "v:claim",
    });

    expect(mocks.from).toHaveBeenCalledWith("vendor_claim_tokens");
    expect(mocks.send).toHaveBeenLastCalledWith(
      inbound.from,
      expect.objectContaining({
        type: "text",
        body: expect.stringMatching(/https:\/\/vendor\.getfetcha\.co\.za\/vendor\/claim\/[A-Za-z0-9_-]+/),
      }),
      "claim-button-message",
    );
  });

  it("reissues a vendor-host claim link when an unclaimed WhatsApp shop asks to log in", async () => {
    mocks.maybeSingle.mockImplementation(async () => ({
      data: mocks.currentTable === "vendors" ? { ...vendor, owner_id: null } : mocks.currentTable === "wa_sessions" ? null : mocks.order,
      error: null,
    }));

    await handleInbound({ ...inbound, kind: "text", text: "LOGIN" });

    expect(mocks.from).toHaveBeenCalledWith("vendor_claim_tokens");
    expect(mocks.send).toHaveBeenLastCalledWith(
      inbound.from,
      expect.objectContaining({
        type: "text",
        body: expect.stringMatching(/https:\/\/vendor\.getfetcha\.co\.za\/vendor\/claim\/[A-Za-z0-9_-]+/),
      }),
      inbound.messageId,
    );
  });

  it("offers customer, driver, and business paths to an unrecognized first-time number", async () => {
    mocks.maybeSingle.mockImplementation(async () => ({
      data: null,
      error: null,
    }));

    await handleInbound({ ...inbound, kind: "text", text: "Hello" });

    expect(mocks.send).toHaveBeenLastCalledWith(
      inbound.from,
      expect.objectContaining({
        type: "buttons",
        buttons: [
          expect.objectContaining({ id: "role:customer", title: "Customer sign-up" }),
          expect.objectContaining({ id: "role:driver", title: "Driver sign-up" }),
          expect.objectContaining({ id: "role:business", title: "Register a business" }),
        ],
      }),
      inbound.messageId,
    );
  });

  it("starts customer registration from the first-contact role button", async () => {
    mocks.maybeSingle.mockImplementation(async () => ({ data: null, error: null }));

    await handleInbound({
      ...inbound,
      kind: "button",
      text: "Customer sign-up",
      replyId: "role:customer",
    });

    expect(mocks.send).toHaveBeenLastCalledWith(
      inbound.from,
      expect.objectContaining({
        type: "text",
        body: expect.stringContaining("What is your full name?"),
      }),
      inbound.messageId,
    );
  });

  it("continues business registration after the business name instead of returning to the first-contact menu", async () => {
    mocks.insert.mockImplementation(() => mocks.currentTable === "vendors"
      ? { select: mocks.select }
      : Promise.resolve({ error: null }));
    mocks.maybeSingle.mockImplementation(async () => ({
      data: mocks.currentTable === "wa_sessions"
        ? { phone_e164: inbound.from, state: "ob_name", ctx: {}, vendor_id: null }
        : null,
      error: null,
    }));

    await handleInbound({ ...inbound, kind: "text", text: "Tumis Kitchen" });

    expect(mocks.send).toHaveBeenLastCalledWith(
      inbound.from,
      expect.objectContaining({
        type: "list",
        body: expect.stringContaining("Choose your main category"),
      }),
      inbound.messageId,
    );
    expect(mocks.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ state: "ob_category", vendor_id: "new-vendor" }),
      { onConflict: "phone_e164" },
    );
  });

  it("processes Accept by button ID even when Zernio also provides the button label as text", async () => {
    await handleInbound({
      ...inbound,
      text: "Accept",
      replyId: `ord:acc:${orderId}`,
    });

    expect(mocks.vendorAccept).toHaveBeenCalledWith(orderId, vendor.id);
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
