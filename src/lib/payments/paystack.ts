import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import { HttpError } from "@/lib/errors";
import type { CheckoutInput, PaymentEvent, PaymentProvider } from "./types";

type PaystackEnvelope<T> = { status: boolean; message?: string; data: T };
type PaystackTransaction = {
  id: number;
  status: string;
  reference: string;
  amount: number;
  currency: string;
  domain?: string;
  metadata?: Record<string, unknown> | string | null;
  customer?: { customer_code?: string; email?: string };
  authorization?: {
    authorization_code?: string;
    reusable?: boolean;
    brand?: string;
    last4?: string;
    exp_month?: string;
    exp_year?: string;
    bank?: string;
    signature?: string;
  };
};
type PaystackWebhook = { event: string; data: PaystackTransaction & Record<string, unknown> };
type PaystackRefundWebhook = {
  event: string;
  data: {
    id: number;
    status: string;
    amount: number;
    currency?: string;
    reference?: string;
    transaction_reference?: string;
    transaction?: { reference?: string };
  };
};

function mode(): "test" | "live" {
  const configured = process.env.PAYSTACK_MODE;
  if (configured === "test" || configured === "live") return configured;
  return process.env.NODE_ENV === "production" ? "live" : "test";
}

function secretKey() {
  const key = mode() === "live" ? process.env.PAYSTACK_RESTRICTED_KEY : process.env.PAYSTACK_RESTRICTED_KEY_TEST;
  if (!key) throw new HttpError(503, `Paystack ${mode()} restricted key is not configured.`);
  return key;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`https://api.paystack.co${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${secretKey()}`,
      "Content-Type": "application/json",
      ...init?.headers,
    },
    cache: "no-store",
  });
  const result = await response.json() as PaystackEnvelope<T>;
  if (!response.ok || !result.status) {
    throw new HttpError(502, result.message || `Paystack request failed (${response.status}).`, "paystack_request_failed");
  }
  return result.data;
}

function encodeMetadata(value?: Record<string, string | number | boolean>) {
  return value ? JSON.stringify(value) : undefined;
}

function toPaymentEvent(transaction: PaystackTransaction, eventId = String(transaction.id)): PaymentEvent {
  let metadata: Record<string, unknown> | undefined;
  if (typeof transaction.metadata === "string") {
    try {
      const parsed: unknown = JSON.parse(transaction.metadata);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) metadata = parsed as Record<string, unknown>;
    } catch { /* Invalid metadata is not trusted for payment routing. */ }
  } else if (transaction.metadata && typeof transaction.metadata === "object" && !Array.isArray(transaction.metadata)) {
    metadata = transaction.metadata;
  }
  return {
    eventId,
    reference: transaction.reference,
    status: transaction.status === "success" ? "paid" : "failed",
    amountCents: transaction.amount,
    providerRef: transaction.reference,
    currency: transaction.currency,
    metadata,
    authorizationCode: transaction.authorization?.authorization_code,
    authorizationReusable: transaction.authorization?.reusable,
    customerCode: transaction.customer?.customer_code,
    authorization: transaction.authorization ? {
      brand: transaction.authorization.brand,
      last4: transaction.authorization.last4,
      expMonth: transaction.authorization.exp_month,
      expYear: transaction.authorization.exp_year,
      bank: transaction.authorization.bank,
      signature: transaction.authorization.signature,
    } : undefined,
  };
}

async function verifyTransaction(reference: string) {
  const encoded = encodeURIComponent(reference);
  const transaction = await request<PaystackTransaction>(`/transaction/verify/${encoded}`);
  if (transaction.reference !== reference) throw new HttpError(502, "Paystack returned a mismatched transaction reference.");
  return toPaymentEvent(transaction);
}

export const paystackProvider: PaymentProvider = {
  name: "paystack",
  async createCheckout(input: CheckoutInput) {
    if (!input.customer.email) throw new HttpError(400, "Enter an email address for your Paystack payment.");
    const channels = input.paymentOption === "apple_pay"
      ? ["apple_pay", "card"]
      : input.paymentOption === "google_pay"
        ? ["google_pay", "card"]
        : input.paymentOption === "pay_online"
          ? undefined
          : input.paymentMethod === "card"
            ? ["card"]
            : ["bank", "bank_transfer", "eft"];
    const data = await request<{ authorization_url: string; reference: string }>("/transaction/initialize", {
      method: "POST",
      body: JSON.stringify({
        email: input.customer.email,
        amount: input.amountCents,
        currency: "ZAR",
        reference: input.reference,
        callback_url: input.returnUrl,
        metadata: encodeMetadata(input.metadata),
        ...(channels ? { channels } : {}),
      }),
    });
    if (!data.authorization_url || data.reference !== input.reference) throw new HttpError(502, "Paystack did not return a valid checkout session.");
    return { redirectUrl: data.authorization_url, providerRef: data.reference };
  },
  async chargeAuthorization(input) {
    if (!input.savedAuthorizationCode || !input.customer.email) {
      throw new HttpError(400, "This saved card is not available for payment.");
    }
    const data = await request<{ authorization_url?: string; status?: string; reference?: string }>(
      "/transaction/charge_authorization",
      {
        method: "POST",
        body: JSON.stringify({
          authorization_code: input.savedAuthorizationCode,
          email: input.customer.email,
          amount: input.amountCents,
          currency: "ZAR",
          reference: input.reference,
          metadata: encodeMetadata(input.metadata),
        }),
      },
    );
    if (data.reference !== input.reference) throw new HttpError(502, "Paystack returned a mismatched saved-card reference.");
    if (data.status === "pending" && data.authorization_url) {
      return { redirectUrl: data.authorization_url, providerRef: data.reference };
    }
    return { providerRef: data.reference };
  },
  async verifyTransaction(reference) {
    return verifyTransaction(reference);
  },
  async parseWebhook(raw, headers) {
    const signature = headers.get("x-paystack-signature") ?? "";
    const expected = createHmac("sha512", secretKey()).update(raw).digest("hex");
    if (signature.length !== expected.length || !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null;

    let payload: PaystackWebhook | PaystackRefundWebhook;
    try {
      payload = JSON.parse(raw) as PaystackWebhook;
    } catch {
      return null;
    }
    if (!payload?.data || !payload.event) return null;
    if (payload.event.startsWith("invoice.")) {
      const data = payload.data as Record<string, unknown>;
      const subscription = data.subscription && typeof data.subscription === "object"
        ? data.subscription as Record<string, unknown>
        : null;
      const subscriptionCode = String(subscription?.subscription_code ?? data.subscription_code ?? "");
      if (!subscriptionCode) return null;
      const amount = Number(data.amount ?? data.amount_cents ?? 0);
      const periodEndValue = data.period_end ?? data.next_payment_date;
      return {
        eventId: `${payload.event}:${String(data.id ?? subscriptionCode)}`,
        reference: subscriptionCode,
        subscriptionCode,
        status: payload.event === "invoice.payment_success" ? "paid" : "failed",
        amountCents: Number.isSafeInteger(amount) && amount >= 0 ? amount : 0,
        currency: typeof data.currency === "string" ? data.currency : undefined,
        eventType: payload.event,
        periodEnd: typeof periodEndValue === "string" ? periodEndValue : undefined,
      };
    }
    if (payload.event === "refund.processed" || payload.event === "refund.failed") {
      const refund = payload as PaystackRefundWebhook;
      const reference = refund.data.transaction?.reference ?? refund.data.transaction_reference ?? refund.data.reference;
      if (!reference) return null;
      return {
        eventId: `${refund.event}:${refund.data.id}`,
        reference,
        status: refund.event === "refund.processed" ? "refunded" : "failed",
        amountCents: refund.data.amount,
        providerRef: String(refund.data.id),
        currency: refund.data.currency,
      };
    }
    if (typeof (payload as PaystackWebhook).data.reference !== "string") return null;
    if (payload.event === "charge.success") {
      const charge = payload as PaystackWebhook;
      const verified = await verifyTransaction(charge.data.reference);
      if (verified.status !== "paid") return null;
      if (charge.data.amount !== verified.amountCents || charge.data.currency !== verified.currency) return null;
      return { ...verified, eventType: charge.event, eventId: `${charge.event}:${charge.data.id}` };
    }
    if (payload.event === "charge.failed") {
      const charge = payload as PaystackWebhook;
      return { ...toPaymentEvent({ ...charge.data, status: "failed" }), eventType: charge.event, eventId: `${charge.event}:${charge.data.id}` };
    }
    return null;
  },
  async deactivateAuthorization(authorizationCode) {
    await request<Record<string, never>>("/authorization/deactivate", {
      method: "POST",
      body: JSON.stringify({ authorization_code: authorizationCode }),
    });
  },
  async refund(input) {
    const data = await request<{ id: number; status: string }>("/refund", {
      method: "POST",
      body: JSON.stringify({
        transaction: input.providerRef,
        amount: input.amountCents,
        currency: "ZAR",
        merchant_note: input.reason.slice(0, 100),
      }),
    });
    if (!data.id) throw new HttpError(502, "Paystack did not return a refund reference.");
    return { refundRef: String(data.id) };
  },
  async listBanks() {
    const data = await request<{ data?: { name?: string; code?: string }[] } | { name?: string; code?: string }[]>(
      "/bank?country=south%20africa&perPage=100",
    );
    const rows = Array.isArray(data) ? data : data.data ?? [];
    return rows.filter((bank): bank is { name: string; code: string } => Boolean(bank.name && bank.code))
      .map((bank) => ({ name: bank.name, code: bank.code }));
  },
  async createTransferRecipient(input) {
    const data = await request<{ recipient_code: string }>("/transferrecipient", {
      method: "POST",
      body: JSON.stringify({
        type: "nuban",
        name: input.name,
        account_number: input.accountNumber,
        bank_code: input.bankCode,
        currency: "ZAR",
      }),
    });
    if (!data.recipient_code) throw new HttpError(502, "Paystack did not return a transfer recipient.");
    return { recipientCode: data.recipient_code };
  },
  async transfer(input) {
    const data = await request<{ transfer_code: string; reference: string }>("/transfer", {
      method: "POST",
      body: JSON.stringify({
        source: "balance",
        amount: input.amountCents,
        recipient: input.recipientCode,
        reason: input.reason.slice(0, 100),
        reference: input.reference,
        currency: "ZAR",
      }),
    });
    if (!data.transfer_code || data.reference !== input.reference) throw new HttpError(502, "Paystack did not return a valid transfer.");
    return { providerRef: data.transfer_code };
  },
  async verifyTransfer(reference) {
    const data = await request<{ status: string; reference: string; transfer_code?: string | null }>(
      `/transfer/verify/${encodeURIComponent(reference)}`,
    );
    if (!data.status || data.reference !== reference) throw new HttpError(502, "Paystack returned an invalid transfer status.");
    return { status: data.status, reference: data.reference, transferCode: data.transfer_code ?? null };
  },
  async createPlan(input) {
    const data = await request<{ plan_code: string }>("/plan", {
      method: "POST",
      body: JSON.stringify({
        name: input.name.slice(0, 100),
        amount: input.amountCents,
        interval: input.interval,
        currency: "ZAR",
        send_invoices: false,
        send_sms: false,
      }),
    });
    if (!data.plan_code) throw new HttpError(502, "Paystack did not return a recurring plan.");
    return { planCode: data.plan_code };
  },
  async createSubscription(input) {
    const data = await request<{ subscription_code: string; email_token?: string; next_payment_date?: string }>("/subscription", {
      method: "POST",
      body: JSON.stringify({
        customer: input.customerCode,
        plan: input.planCode,
        authorization: input.authorizationCode,
      }),
    });
    if (!data.subscription_code) throw new HttpError(502, "Paystack did not return a subscription.");
    return {
      subscriptionCode: data.subscription_code,
      emailToken: data.email_token,
      nextPaymentDate: data.next_payment_date,
    };
  },
  async cancelSubscription(input) {
    await request<Record<string, never>>("/subscription/disable", {
      method: "POST",
      body: JSON.stringify({ code: input.subscriptionCode, token: input.emailToken }),
    });
  },
};

export function paystackMode() {
  return mode();
}
