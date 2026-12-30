import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { getPayments } from "@/lib/payments";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Plan = z.object({ plan: z.enum(["daily", "weekly"]) });
const StartedSubscription = z.object({
  status: z.enum(["paid", "pending"]),
  paymentMethod: z.enum(["wallet", "wallet_paystack"]),
  walletContributionCents: z.number().int().nonnegative(),
  paystackAmountCents: z.number().int().nonnegative(),
  periodEnd: z.string(),
});

export async function GET() {
  try {
    const { vendor } = await requireVendor();
    const admin = supabaseAdmin();
    const [{ data: current, error: currentError }, { data: history, error: historyError }, { data: wallet, error: walletError }] = await Promise.all([
      admin.from("vendors")
        .select("subscription_plan,trial_ends_at,subscription_ends_at,is_store_active,created_at,status")
        .eq("id", vendor.id).single(),
      admin.from("merchant_subscriptions")
        .select("id,plan,amount,payment_method,reference,period_start,period_end,created_at,status,wallet_contribution_cents,paystack_amount_cents")
        .eq("merchant_id", vendor.id).order("created_at", { ascending: false }).limit(100),
      admin.rpc("vendor_wallet", { p_vendor: vendor.id }).single(),
    ]);
    if (currentError) throw currentError;
    if (historyError) throw historyError;
    if (walletError) throw walletError;
    return Response.json({ subscription: current, history: history ?? [], wallet }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    return toResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const { user, vendor } = await requireVendor();
    const { plan } = Plan.parse(await request.json());
    const reference = randomUUID();
    const admin = supabaseAdmin();
    const { data, error } = await admin.rpc("begin_vendor_subscription_checkout", {
      p_vendor: vendor.id,
      p_plan: plan,
      p_reference: reference,
    });
    if (error) {
      if (error.message === "subscription_checkout_pending") {
        throw new HttpError(409, "Finish or wait for your existing subscription checkout before starting another.");
      }
      throw error;
    }

    const started = StartedSubscription.safeParse(data);
    if (!started.success) throw new Error("Subscription checkout returned invalid data.");
    if (started.data.status === "paid") {
      return Response.json({
        paidWithWallet: true,
        walletContributionCents: started.data.walletContributionCents,
        subscriptionEndsAt: started.data.periodEnd,
      });
    }

    const provider = getPayments();
    const email = user.email ?? vendor.email;
    const url = new URL(request.url);
    if (provider.name === "mock" && process.env.NODE_ENV !== "production") {
      return Response.json({
        redirectUrl: `${url.origin}/vendor/subscriptions?reference=${reference}`,
        reference,
      });
    }
    if (!email) {
      const { error: releaseError } = await admin.rpc("settle_vendor_subscription_payment", {
        p_reference: reference,
        p_paid: false,
        p_provider_reference: null,
      });
      if (releaseError) console.error("Could not release a vendor subscription wallet hold.", releaseError);
      throw new HttpError(400, "Add an email address before paying the remaining balance via Paystack.");
    }
    try {
      const checkout = await provider.createCheckout({
        groupId: reference,
        reference,
        amountCents: started.data.paystackAmountCents,
        paymentMethod: "card",
        customer: {
          name: user.user_metadata?.full_name ?? vendor.business_name,
          ...(vendor.whatsapp_e164 ? { phone: vendor.whatsapp_e164 } : {}),
          email,
        },
        metadata: {
          kind: "vendor_subscription",
          vendorId: vendor.id,
          plan,
          walletContributionCents: started.data.walletContributionCents,
        },
        returnUrl: new URL(`/vendor/subscriptions?reference=${reference}`, url.origin).toString(),
        cancelUrl: new URL(`/vendor/subscriptions?payment=cancelled&reference=${reference}`, url.origin).toString(),
        notifyUrl: new URL("/api/webhooks/payments", url.origin).toString(),
      });
      return Response.json({
        redirectUrl: checkout.redirectUrl,
        reference,
        walletContributionCents: started.data.walletContributionCents,
        paystackAmountCents: started.data.paystackAmountCents,
      });
    } catch (checkoutError) {
      const { error: releaseError } = await admin.rpc("settle_vendor_subscription_payment", {
        p_reference: reference,
        p_paid: false,
        p_provider_reference: null,
      });
      if (releaseError) console.error("Could not release a vendor subscription wallet hold.", releaseError);
      throw checkoutError;
    }
  } catch (error) {
    return toResponse(error);
  }
}
