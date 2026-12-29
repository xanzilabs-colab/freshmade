import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { getPayments } from "@/lib/payments";
import { refundLateVendorSubscriptionPayment } from "@/lib/payments/vendor-subscription-refunds";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Input = z.object({ reference: z.string().uuid(), cancel: z.boolean().optional() });
const Settlement = z.object({
  status: z.enum(["paid", "failed", "expired", "refunded"]),
  periodEnd: z.string().optional(),
  paystackAmountCents: z.number().int().nonnegative().optional(),
});

export async function POST(request: Request) {
  try {
    const { user, vendor } = await requireVendor();
    const { reference, cancel } = Input.parse(await request.json());
    const admin = supabaseAdmin();
    const { data: subscription, error } = await admin.from("merchant_subscriptions")
      .select("id,merchant_id,plan,amount,paystack_amount_cents,status,period_end")
      .eq("reference", reference).eq("merchant_id", vendor.id).maybeSingle();
    if (error) throw error;
    if (!subscription) throw new HttpError(404, "Subscription payment not found.");

    if (subscription.status === "paid") {
      return Response.json({ status: "paid", periodEnd: subscription.period_end });
    }

    const provider = getPayments();
    if (provider.name === "mock" && process.env.NODE_ENV !== "production") {
      const { data, error: settleError } = await admin.rpc("settle_vendor_subscription_payment", {
        p_reference: reference,
        p_paid: !cancel,
        p_provider_reference: reference,
      });
      if (settleError) throw settleError;
      const settlement = Settlement.safeParse(data);
      if (!settlement.success) throw new Error("Subscription payment returned invalid data.");
      if (settlement.data.status === "paid") {
        return Response.json({ status: "paid", periodEnd: settlement.data.periodEnd });
      }
      if (cancel) return Response.json({ status: settlement.data.status });
      throw new HttpError(409, "This subscription checkout is no longer active.");
    }

    if (!provider.verifyTransaction) {
      if (cancel) throw new HttpError(503, "This payment provider cannot confirm whether the subscription payment completed.");
      throw new HttpError(503, "This payment provider cannot verify subscriptions.");
    }
    const event = await provider.verifyTransaction(reference);
    if (event.reference !== reference || event.amountCents !== subscription.paystack_amount_cents) {
      throw new HttpError(409, "We could not verify this subscription payment.");
    }

    if (event.status !== "paid" && !cancel && event.status !== "failed") {
      throw new HttpError(409, "The subscription payment is still pending.");
    }

    const { data, error: settleError } = await admin.rpc("settle_vendor_subscription_payment", {
      p_reference: reference,
      p_paid: event.status === "paid",
      p_provider_reference: event.providerRef ?? reference,
    });
    if (settleError) throw settleError;
    const settlement = Settlement.safeParse(data);
    if (!settlement.success) throw new Error("Subscription payment returned invalid data.");
    if (event.status === "paid" && ["expired", "failed"].includes(settlement.data.status)) {
      const refund = await refundLateVendorSubscriptionPayment({
        subscriptionId: subscription.id,
        providerReference: event.providerRef ?? reference,
        amountCents: subscription.paystack_amount_cents,
        initiatedBy: user.id,
      });
      if (!refund.claimed) throw new HttpError(409, "The late payment refund is already being processed.");
      throw new HttpError(409, "The checkout expired. The late payment is being refunded; start a new subscription checkout.");
    }
    if (cancel) {
      return Response.json({ status: settlement.data.status });
    }
    if (event.status !== "paid" || settlement.data.status !== "paid") {
      throw new HttpError(409, "We could not verify this subscription payment.");
    }
    return Response.json({ status: "paid", periodEnd: settlement.data.periodEnd });
  } catch (error) {
    return toResponse(error);
  }
}
