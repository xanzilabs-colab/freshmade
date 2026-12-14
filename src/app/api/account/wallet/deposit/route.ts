import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireCustomer } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { assertPaymentProviderReady, getPayments } from "@/lib/payments";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Input = z.object({
  amountCents: z.number().int().min(1000).max(5_000_000),
  email: z.string().trim().email().max(254).optional(),
});

export async function POST(request: Request) {
  try {
    const user = await requireCustomer();
    if (user.is_anonymous) throw new HttpError(401, "Save your Fetcha account before adding wallet funds.");
    const input = Input.parse(await request.json());
    assertPaymentProviderReady();
    const provider = getPayments();
    if (provider.name !== "mock" && provider.name !== "paystack") {
      throw new HttpError(503, "Wallet deposits are not available with the configured payment provider.");
    }
    const { data: profile, error: profileError } = await supabaseAdmin().from("profiles")
      .select("full_name,phone_e164").eq("id", user.id).single();
    if (profileError) throw profileError;
    const email = input.email ?? user.email ?? undefined;
    if (provider.name === "paystack" && !email) {
      throw new HttpError(400, "Add an email address for your Paystack deposit.");
    }

    const reference = randomUUID();
    const isDemo = provider.name === "mock" || process.env.PAYSTACK_MODE === "test";
    const { error: createError } = await supabaseAdmin().rpc("create_customer_wallet_deposit", {
      p_customer: user.id,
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

    const origin = new URL(request.url).origin;
    const appUrl = provider.name === "mock" && process.env.NODE_ENV !== "production"
      ? origin
      : process.env.NEXT_PUBLIC_APP_URL ?? origin;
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
          email,
        },
        metadata: { kind: "wallet_topup", transaction_type: "wallet_topup", customer_id: user.id },
        returnUrl: `${appUrl}/api/account/wallet/deposit/return?reference=${reference}`,
        cancelUrl: `${appUrl}/account/wallet?deposit=cancelled`,
        notifyUrl: `${appUrl}/api/webhooks/payments`,
      });
      return Response.json({ redirectUrl: payment.redirectUrl, reference });
    } catch (paymentError) {
      const { error: settleError } = await supabaseAdmin().rpc("settle_customer_wallet_deposit", {
        p_reference: reference,
        p_provider_reference: "checkout-start-failed",
        p_paid: false,
      });
      if (settleError) throw settleError;
      throw paymentError;
    }
  } catch (error) {
    return toResponse(error);
  }
}
