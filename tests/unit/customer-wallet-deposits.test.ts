import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCustomerWalletDeposit } from "@/lib/customer-wallet-deposits";

const mocks = vi.hoisted(() => ({
  supabaseAdmin: vi.fn(),
  from: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  single: vi.fn(),
  rpc: vi.fn(),
  createCheckout: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: mocks.supabaseAdmin }));
vi.mock("@/lib/payments", () => ({
  assertPaymentProviderReady: vi.fn(),
  getPayments: () => ({ name: "paystack", createCheckout: mocks.createCheckout }),
}));

const oldProvider = process.env.PAYMENT_PROVIDER;

beforeEach(() => {
  vi.clearAllMocks();
  process.env.PAYMENT_PROVIDER = "paystack";
  const query = { select: mocks.select, eq: mocks.eq, single: mocks.single };
  mocks.from.mockReturnValue(query);
  mocks.select.mockReturnValue(query);
  mocks.eq.mockReturnValue(query);
  mocks.single.mockResolvedValue({
    data: { full_name: "Amahle Mokoena", phone_e164: "+27821234567" },
    error: null,
  });
  mocks.rpc.mockResolvedValue({ error: null });
  mocks.supabaseAdmin.mockReturnValue({ from: mocks.from, rpc: mocks.rpc });
  mocks.createCheckout.mockResolvedValue({ redirectUrl: "https://paystack.example/checkout" });
});

afterEach(() => {
  if (oldProvider === undefined) delete process.env.PAYMENT_PROVIDER;
  else process.env.PAYMENT_PROVIDER = oldProvider;
});

describe("customer wallet deposits", () => {
  it("creates a Paystack checkout link and records the pending wallet deposit", async () => {
    const result = await createCustomerWalletDeposit({
      customerId: "customer-1",
      amountCents: 25_000,
      email: "customer@example.com",
      appUrl: "https://app.getfetcha.co.za",
    });

    expect(result.redirectUrl).toBe("https://paystack.example/checkout");
    expect(mocks.rpc).toHaveBeenCalledWith("create_customer_wallet_deposit", expect.objectContaining({
      p_customer: "customer-1",
      p_amount_cents: 25_000,
      p_provider: "paystack",
      p_is_demo: false,
    }));
    expect(mocks.createCheckout).toHaveBeenCalledWith(expect.objectContaining({
      amountCents: 25_000,
      paymentMethod: "card",
      customer: {
        name: "Amahle Mokoena",
        phone: "+27821234567",
        email: "customer@example.com",
      },
      returnUrl: expect.stringContaining("/api/account/wallet/deposit/return?reference="),
    }));
  });

  it("settles the deposit as failed if the Paystack link cannot be created", async () => {
    mocks.createCheckout.mockRejectedValue(new Error("Paystack unavailable."));

    await expect(createCustomerWalletDeposit({
      customerId: "customer-1",
      amountCents: 25_000,
      email: "customer@example.com",
      appUrl: "https://app.getfetcha.co.za",
    })).rejects.toThrow("Paystack unavailable");

    expect(mocks.rpc).toHaveBeenLastCalledWith("settle_customer_wallet_deposit", {
      p_reference: expect.any(String),
      p_provider_reference: "checkout-start-failed",
      p_paid: false,
    });
  });
});
