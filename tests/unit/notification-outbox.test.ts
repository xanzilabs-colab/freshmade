import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  supabaseAdmin: vi.fn(),
  from: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  lte: vi.fn(),
  order: vi.fn(),
  like: vi.fn(),
  contains: vi.fn(),
  limit: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: mocks.supabaseAdmin }));

import { dispatchOutbox } from "@/lib/notify";

beforeEach(() => {
  vi.clearAllMocks();
  const query = {
    select: mocks.select,
    eq: mocks.eq,
    lte: mocks.lte,
    order: mocks.order,
    like: mocks.like,
    contains: mocks.contains,
    limit: mocks.limit,
  };
  for (const method of [mocks.select, mocks.eq, mocks.lte, mocks.order, mocks.like, mocks.contains]) {
    method.mockReturnValue(query);
  }
  mocks.limit.mockResolvedValue({ data: [], error: null });
  mocks.from.mockReturnValue(query);
  mocks.supabaseAdmin.mockReturnValue({ from: mocks.from });
});

describe("notification outbox dispatch filters", () => {
  it("selects order push rows by their dedupe key", async () => {
    const orderId = "d9499630-99c7-4ab2-9c0a-86ab59274c84";

    await dispatchOutbox(50, { channel: "push", orderId });

    expect(mocks.like).toHaveBeenCalledWith("dedupe_key", `push:${orderId}:%`);
    expect(mocks.contains).not.toHaveBeenCalled();
  });

  it("continues selecting order WhatsApp rows by their payload", async () => {
    const orderId = "d9499630-99c7-4ab2-9c0a-86ab59274c84";

    await dispatchOutbox(10, { channel: "whatsapp", orderId });

    expect(mocks.contains).toHaveBeenCalledWith("payload", { orderId });
    expect(mocks.like).not.toHaveBeenCalled();
  });
});
