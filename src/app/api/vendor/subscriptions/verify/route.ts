import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { getPayments } from "@/lib/payments";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Input = z.object({ reference: z.string().uuid() });

export async function POST(request: Request) {
  try {
    const { vendor } = await requireVendor();
    const { reference } = Input.parse(await request.json());
    const admin = supabaseAdmin();
    const { data: subscription, error } = await admin.from("merchant_subscriptions")
      .select("id,merchant_id,plan,amount,period_start,period_end")
      .eq("reference", reference).eq("merchant_id", vendor.id).maybeSingle();
    if (error) throw error;
    if (!subscription) throw new HttpError(404, "Subscription payment not found.");

    const provider = getPayments();
    if (provider.name === "mock" && process.env.NODE_ENV !== "production") {
      const { data: updated, error: updateError } = await admin.from("vendors")
        .update({
          subscription_plan: subscription.plan,
          subscription_ends_at: subscription.period_end,
          is_store_active: true,
        })
        .eq("id", vendor.id)
        .select("subscription_plan,subscription_ends_at,is_store_active")
        .single();
      if (updateError) throw updateError;
      return Response.json({ subscription: updated });
    }
    if (!provider.verifyTransaction) throw new HttpError(503, "This payment provider cannot verify subscriptions.");
    const event = await provider.verifyTransaction(reference);
    if (event.reference !== reference || event.status !== "paid" || event.amountCents !== Math.round(subscription.amount * 100)) {
      throw new HttpError(409, "We could not verify this subscription payment.");
    }

    const { data: updated, error: updateError } = await admin.from("vendors")
      .update({
        subscription_plan: subscription.plan,
        subscription_ends_at: subscription.period_end,
        is_store_active: true,
      })
      .eq("id", vendor.id)
      .select("subscription_plan,subscription_ends_at,is_store_active")
      .maybeSingle();
    if (updateError) throw updateError;
    if (!updated) throw new HttpError(409, "This subscription was already updated.");
    return Response.json({ subscription: updated });
  } catch (error) {
    return toResponse(error);
  }
}
