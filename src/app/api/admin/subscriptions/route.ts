import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Activation = z.object({
  merchantId: z.string().uuid(),
  plan: z.enum(["daily", "weekly"]),
  paymentMethod: z.enum(["cash", "eft"]),
  reference: z.string().trim().max(100).optional(),
});

export async function POST(request: Request) {
  try {
    const user = await requireRole("admin");
    const input = Activation.parse(await request.json());
    const admin = supabaseAdmin();
    const { data: merchant, error: merchantError } = await admin.from("vendors")
      .select("id").eq("id", input.merchantId).maybeSingle();
    if (merchantError) throw merchantError;
    if (!merchant) throw new HttpError(404, "Vendor not found.");

    const periodStart = new Date();
    const periodEnd = new Date(periodStart.getTime() + (input.plan === "daily" ? 1 : 7) * 24 * 60 * 60_000);
    const amount = input.plan === "daily" ? 35 : 180;
    const { error: historyError } = await admin.from("merchant_subscriptions").insert({
      merchant_id: merchant.id,
      plan: input.plan,
      amount,
      payment_method: input.paymentMethod,
      reference: input.reference ?? `manual-${randomUUID()}`,
      period_start: periodStart.toISOString(),
      period_end: periodEnd.toISOString(),
    });
    if (historyError) throw historyError;
    const { error: updateError } = await admin.from("vendors").update({
      subscription_plan: input.plan,
      subscription_ends_at: periodEnd.toISOString(),
      is_store_active: true,
    }).eq("id", merchant.id);
    if (updateError) throw updateError;
    const { error: auditError } = await admin.from("admin_audit").insert({
      actor_id: user.id,
      action: "vendor_subscription_activated",
      target: merchant.id,
      details: { plan: input.plan, paymentMethod: input.paymentMethod, periodEnd: periodEnd.toISOString() },
    });
    if (auditError) throw auditError;
    return Response.json({ activated: true, periodEnd: periodEnd.toISOString() });
  } catch (error) {
    return toResponse(error);
  }
}
