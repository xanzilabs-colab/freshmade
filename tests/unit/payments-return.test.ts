import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireCustomer: vi.fn(),
  supabaseAdmin: vi.fn(),
  rpc: vi.fn(),
  verifyTransaction: vi.fn(),
  refund: vi.fn(),
  processNewVendorOrder: vi.fn(),
  dispatchOutbox: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ requireCustomer: mocks.requireCustomer }));
vi.mock("@/lib/payments", () => ({
  getPayments: () => ({ verifyTransaction: mocks.verifyTransaction, refund: mocks.refund, name: "paystack" }),
  paymentAccountingProvider: () => "paystack",
}));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: mocks.supabaseAdmin }));
vi.mock("@/lib/notify", () => ({
  dispatchOutbox: mocks.dispatchOutbox,
  processNewVendorOrder: mocks.processNewVendorOrder,
}));
vi.mock("@/lib/payments/saved-cards", () => ({ saveReusableCard: vi.fn() }));
vi.mock("@/lib/payments/parcel", () => ({
  markParcelOnlinePaymentFailed: vi.fn(),
  markParcelOnlinePaymentPaid: vi.fn(),
}));

import { GET } from "@/app/api/payments/return/route";

const checkoutId = "60a9e83a-abba-4c0d-83bd-e8ec4a75be0f";

function query(data: unknown) {
  const result = { data, error: null };
  const builder = {
    select: vi.fn(() => builder),
    eq: vi.fn(() => builder),
    in: vi.fn(() => builder),
    update: vi.fn(() => builder),
    insert: vi.fn(() => builder),
    maybeSingle: vi.fn(async () => result),
    single: vi.fn(async () => result),
    then: (resolve: (value: typeof result) => unknown, reject?: (reason: unknown) => unknown) =>
      Promise.resolve(result).then(resolve, reject),
  };
  return builder;
}

describe("verified payment return", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireCustomer.mockResolvedValue({ id: "customer-id" });
    mocks.rpc.mockResolvedValue({ data: "ok", error: null });
    mocks.verifyTransaction.mockResolvedValue({
      eventId: "transaction-id",
      reference: checkoutId,
      providerRef: checkoutId,
      status: "paid",
      amountCents: 12500,
      currency: "ZAR",
    });
    mocks.processNewVendorOrder.mockResolvedValue(undefined);
    mocks.dispatchOutbox.mockResolvedValue(undefined);
    mocks.supabaseAdmin.mockReturnValue({
      from: (table: string) => {
        if (table === "checkout_groups") return query({ id: checkoutId, total_cents: 12500, payment_status: "unpaid" });
        if (table === "payment_transactions") return query(null);
        if (table === "orders") return query([{ id: "order-id" }]);
        throw new Error(`Unexpected table: ${table}`);
      },
      rpc: mocks.rpc,
    });
  });

  it("creates and dispatches webhook-owned orders after verifying the returned payment", async () => {
    const response = await GET(new Request(`https://freshmade.test/api/payments/return?reference=${checkoutId}`));

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(`https://freshmade.test/orders?paid=${checkoutId}`);
    expect(mocks.rpc).toHaveBeenCalledWith("mark_checkout_group_paid", {
      p_group: checkoutId,
      p_provider: "paystack",
      p_reference: checkoutId,
    });
    expect(mocks.processNewVendorOrder).toHaveBeenCalledWith("order-id");
    expect(mocks.dispatchOutbox).toHaveBeenCalledOnce();
  });

  it("does not claim success when the verified payment cannot be applied", async () => {
    mocks.rpc.mockResolvedValue({ data: "not_found", error: null });

    const response = await GET(new Request(`https://freshmade.test/api/payments/return?reference=${checkoutId}`));
    const body = await response.json() as { error: string };

    expect(response.status).toBe(409);
    expect(body.error).toContain("could not be applied");
    expect(mocks.processNewVendorOrder).not.toHaveBeenCalled();
  });
});
