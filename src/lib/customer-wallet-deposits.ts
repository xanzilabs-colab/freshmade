import "server-only";
import { randomUUID } from "node:crypto";
import { HttpError } from "@/lib/errors";
import { assertPaymentProviderReady, getPayments } from "@/lib/payments";
import { supabaseAdmin } from "@/lib/supabase/admin";

export async function createCustomerWalletDeposit(input: {
  customerId: string;
  amountCents: number;
  email?: string;
  appUrl: string;
}) {
  if (!Number.isInteger(input.amountCents) || input.amountCents < 1_000 || input.amountCents > 5_000_000) {
    throw new HttpError(400, "Add between R10.00 and R50,000.00 per deposit.");
  }
  const provider = getPayments();
  assertPaymentProviderReady();
  if (provider.name !== "mock" && provider.name !== "paystack") {
    throw new HttpError(503, "Wallet deposits are not available with the configured payment provider.");
  }
  if (provider.name === "paystack" && !input.email?.trim()) {
    throw new HttpError(400, "Enter an email address for your Paystack deposit.");
  }
  const appUrl = new URL(input.appUrl).origin;
  const admin = supabaseAdmin();
  const { data: profile, error: profileError } = await admin.from("profiles")
    .select("full_name,phone_e164").eq("id", input.customerId).single();
  if (profileError) throw profileError;

  const reference = randomUUID();
  const isDemo = provider.name === "mock" || process.env.PAYSTACK_MODE === "test";
  const { error: createError } = await admin.rpc("create_customer_wallet_deposit", {
    p_customer: input.customerId,
    p_amount_cents: input.amountCents,
    p_reference: reference,
    p_provider: provider.name,
    p_is_demo: isDemo,
  });
  if (createError) {
    const messages: Record<string, string> = {
      invalid_wallet_deposit_amount: "Add between R10.00 and R50,000.00 per deposit.",
      saved_customer_account_required: "Save your Fetcha account before adding wallet funds.",
      wallet_not_found: "Your Fetcha wallet could not be found.",
    };
    throw new HttpError(409, messages[createError.message] ?? "Could not start your wallet deposit.");
  }

  try {
    const payment = await provider.createCheckout({
      groupId: reference,
      reference,
      amountCents: input.amountCents,
      paymentMethod: "card",
      paymentOption: "card",
      customer: {
        name: profile.full_name ?? "Fetcha customer",
        phone: profile.phone_e164 ?? "",
        ...(input.email?.trim() ? { email: input.email.trim() } : {}),
      },
      metadata: { kind: "wallet_topup", transaction_type: "wallet_topup", customer_id: input.customerId },
      returnUrl: `${appUrl}/api/account/wallet/deposit/return?reference=${reference}`,
      cancelUrl: `${appUrl}/account/wallet?deposit=cancelled`,
      notifyUrl: `${appUrl}/api/webhooks/payments`,
    });
    return { reference, redirectUrl: payment.redirectUrl };
  } catch (paymentError) {
    const { error: settleError } = await admin.rpc("settle_customer_wallet_deposit", {
      p_reference: reference,
      p_provider_reference: "checkout-start-failed",
      p_paid: false,
    });
    if (settleError) throw settleError;
    throw paymentError;
  }
}
