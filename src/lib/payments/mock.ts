import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { PaymentEvent, PaymentProvider } from "./types";

const MockEvent = z.object({
  eventId: z.string().min(1),
  reference: z.string().uuid(),
  status: z.enum(["paid", "failed", "refunded"]),
  amountCents: z.number().int().nonnegative(),
  providerRef: z.string().optional(),
});

export const mockProvider: PaymentProvider = {
  name: "mock",
  async createCheckout(input) {
    if (process.env.NODE_ENV === "production") throw new Error("Mock payments are disabled in production.");
    const base = new URL(input.returnUrl).origin;
    if (input.metadata?.transaction_type === "parcel") {
      return { redirectUrl: `${base}/dev/pay/parcel/${input.reference}`, providerRef: `mock-${input.reference}` };
    }
    if (input.metadata?.kind === "ad_campaign") {
      return { redirectUrl: `${base}/dev/pay/ad/${input.reference}`, providerRef: `mock-${input.reference}` };
    }
    if (input.metadata?.kind === "wallet_topup") {
      return { redirectUrl: `${base}/dev/pay/wallet/${input.reference}`, providerRef: `mock-${input.reference}` };
    }
    return { redirectUrl: `${base}/dev/pay/${input.groupId}`, providerRef: `mock-${input.groupId}` };
  },
  async parseWebhook(raw, headers): Promise<PaymentEvent | null> {
    if (process.env.NODE_ENV === "production") return null;
    if (!process.env.CRON_SECRET) return null;
    const signature = headers.get("x-mock-payment-signature") ?? "";
    const expected = createHmac("sha256", process.env.CRON_SECRET ?? "").update(raw).digest("hex");
    if (signature.length !== expected.length || !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null;
    let payload: unknown;
    try { payload = JSON.parse(raw); } catch { return null; }
    const parsed = MockEvent.safeParse(payload);
    return parsed.success ? parsed.data : null;
  },
  async refund(input) {
    return { refundRef: `mock-refund-${input.providerRef}-${input.amountCents}` };
  },
};

export function signMockPayment(raw: string) {
  if (!process.env.CRON_SECRET) throw new Error("CRON_SECRET is required to sign mock payment events.");
  return createHmac("sha256", process.env.CRON_SECRET ?? "").update(raw).digest("hex");
}
