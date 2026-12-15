import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { getPayments } from "@/lib/payments";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Plan = z.object({ plan: z.enum(["daily", "weekly"]) });

export async function GET() {
  try {
    const { vendor } = await requireVendor();
    const admin = supabaseAdmin();
    const [{ data: current, error: currentError }, { data: history, error: historyError }] = await Promise.all([
      admin.from("vendors")
        .select("subscription_plan,subscription_ends_at,is_store_active")
        .eq("id", vendor.id).single(),
      admin.from("merchant_subscriptions")
        .select("id,plan,amount,payment_method,reference,period_start,period_end,created_at")
        .eq("merchant_id", vendor.id).order("created_at", { ascending: false }).limit(100),
    ]);
    if (currentError) throw currentError;
    if (historyError) throw historyError;
    return Response.json({ subscription: current, history: history ?? [] }, {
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
    const amount = plan === "daily" ? 35 : 180;
    const reference = randomUUID();
    const periodStart = new Date();
    const periodEnd = new Date(periodStart.getTime() + (plan === "daily" ? 1 : 7) * 24 * 60 * 60_000);
    const admin = supabaseAdmin();
    const { error } = await admin.from("merchant_subscriptions").insert({
      merchant_id: vendor.id,
      plan,
      amount,
      payment_method: "paystack",
      reference,
      period_start: periodStart.toISOString(),
      period_end: periodEnd.toISOString(),
    });
    if (error) throw error;

    const provider = getPayments();
    if (!user.email) throw new HttpError(400, "Add an email address before paying for a subscription.");
    const url = new URL(request.url);
    if (provider.name === "mock" && process.env.NODE_ENV !== "production") {
      return Response.json({
        redirectUrl: `${url.origin}/vendor/subscriptions?reference=${reference}`,
        reference,
      });
    }
    const checkout = await provider.createCheckout({
      groupId: reference,
      reference,
      amountCents: Math.round(amount * 100),
      paymentMethod: "card",
      customer: {
        name: user.user_metadata?.full_name ?? vendor.business_name,
        ...(vendor.whatsapp_e164 ? { phone: vendor.whatsapp_e164 } : {}),
        email: user.email,
      },
      metadata: { kind: "vendor_subscription", vendorId: vendor.id, plan },
      returnUrl: new URL("/vendor/subscriptions", url.origin).toString(),
      cancelUrl: new URL("/vendor/subscriptions?payment=cancelled", url.origin).toString(),
      notifyUrl: new URL("/api/webhooks/payments", url.origin).toString(),
    });
    return Response.json({ redirectUrl: checkout.redirectUrl, reference });
  } catch (error) {
    return toResponse(error);
  }
}
