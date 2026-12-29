import "server-only";
import { getPayments } from "@/lib/payments";
import { supabaseAdmin } from "@/lib/supabase/admin";

export async function refundLateVendorSubscriptionPayment(input: {
  subscriptionId: string;
  providerReference: string;
  amountCents: number;
  initiatedBy?: string;
}) {
  const admin = supabaseAdmin();
  const { data: claim, error: claimError } = await admin.from("refunds")
    .insert({
      merchant_subscription_id: input.subscriptionId,
      amount_cents: input.amountCents,
      reason: "Late vendor subscription payment",
      status: "processing",
      method: "paystack",
      ...(input.initiatedBy ? { initiated_by: input.initiatedBy } : {}),
    })
    .select("id")
    .single();
  if (claimError?.code === "23505") return { claimed: false };
  if (claimError) throw claimError;

  const refund = await getPayments().refund({
    providerRef: input.providerReference,
    amountCents: input.amountCents,
    reason: "Late vendor subscription payment",
  });
  const { error: saveRefundError } = await admin.from("refunds")
    .update({ provider_ref: refund.refundRef })
    .eq("id", claim.id);
  if (saveRefundError) throw saveRefundError;

  const { error: markRefundedError } = await admin.from("merchant_subscriptions")
    .update({ status: "refunded" })
    .eq("id", input.subscriptionId)
    .in("status", ["expired", "failed"]);
  if (markRefundedError) throw markRefundedError;
  return { claimed: true };
}
