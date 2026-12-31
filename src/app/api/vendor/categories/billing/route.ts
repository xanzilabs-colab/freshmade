import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { getPayments } from "@/lib/payments";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Input = z.object({ categoryId: z.string().uuid() });

export async function POST(request: Request) {
  try {
    const { user, vendor } = await requireVendor();
    const { categoryId } = Input.parse(await request.json());
    const admin = supabaseAdmin();
    const [
      { data: membership, error: membershipError },
      { data: category, error: categoryError },
      { data: settingsRows, error: settingsError },
      { data: memberships, error: allMembershipsError },
    ] = await Promise.all([
      admin.from("vendor_category_memberships").select("status,is_main")
        .eq("vendor_id", vendor.id).eq("category_id", categoryId).maybeSingle(),
      admin.from("categories").select("is_restricted,name").eq("id", categoryId).maybeSingle(),
      admin.from("platform_settings").select("key,value")
        .in("key", ["vendor_category_free_limit", "vendor_category_monthly_price_cents", "vendor_category_charge_extras"]),
      admin.from("vendor_category_memberships").select("category_id,status")
        .eq("vendor_id", vendor.id).neq("status", "removed"),
    ]);
    if (membershipError) throw membershipError;
    if (categoryError) throw categoryError;
    if (settingsError) throw settingsError;
    if (allMembershipsError) throw allMembershipsError;
    if (!membership || membership.is_main || membership.status !== "pending_payment") {
      throw new HttpError(409, "This category is not waiting for payment.");
    }
    if (!category) throw new HttpError(404, "Category not found.");
    if (category.is_restricted) {
      const { data: document, error } = await admin.from("vendor_category_documents").select("status")
        .eq("vendor_id", vendor.id).eq("category_id", categoryId).maybeSingle();
      if (error) throw error;
      if (document?.status !== "approved") throw new HttpError(409, "Admin approval and the required document are needed before payment.");
    }
    const settings = new Map((settingsRows ?? []).map((row) => [row.key, row.value]));
    const asNumber = (key: string, fallback: number) => {
      const value = Number(settings.get(key));
      return Number.isSafeInteger(value) && value >= 0 ? value : fallback;
    };
    const chargeExtras = settings.get("vendor_category_charge_extras") === true
      || settings.get("vendor_category_charge_extras") === "true";
    const freeLimit = asNumber("vendor_category_free_limit", 3);
    if (!chargeExtras || (memberships ?? []).length <= freeLimit) {
      const { error } = await admin.from("vendor_category_memberships").update({
        status: "active", updated_at: new Date().toISOString(),
      }).eq("vendor_id", vendor.id).eq("category_id", categoryId).eq("status", "pending_payment");
      if (error) throw error;
      return Response.json({ status: "active" });
    }
    const email = user.email ?? vendor.email;
    if (!email) throw new HttpError(400, "Add an email address before paying for an extra category.");
    const provider = getPayments();
    if (provider.name !== "paystack") throw new HttpError(503, "Extra categories require Paystack card billing.");
    const { data: prior, error: priorError } = await admin.from("vendor_category_subscriptions")
      .select("reference,status,checkout_url").eq("vendor_id", vendor.id).eq("category_id", categoryId)
      .in("status", ["pending_payment", "activating", "active", "past_due", "cancel_at_period_end"])
      .maybeSingle();
    if (priorError) throw priorError;
    if (prior?.status === "pending_payment") {
      return Response.json({ status: prior.status, reference: prior.reference, redirectUrl: prior.checkout_url }, { status: 202 });
    }
    if (prior) throw new HttpError(409, "A category subscription is already active or being processed.");

    const reference = randomUUID();
    const amountCents = asNumber("vendor_category_monthly_price_cents", 4900);
    if (amountCents < 1) throw new HttpError(503, "The monthly category price is not configured.");
    const { data: inserted, error: insertError } = await admin.from("vendor_category_subscriptions")
      .insert({
        vendor_id: vendor.id,
        category_id: categoryId,
        reference,
        amount_cents: amountCents,
      }).select("id").single();
    if (insertError?.code === "23505") throw new HttpError(409, "A category checkout is already active.");
    if (insertError) throw insertError;

    const url = new URL(request.url);
    try {
      const checkout = await provider.createCheckout({
        groupId: reference,
        reference,
        amountCents,
        paymentMethod: "card",
        customer: {
          name: String(user.user_metadata?.full_name ?? vendor.business_name),
          phone: vendor.whatsapp_e164,
          email,
        },
        metadata: { kind: "vendor_category", vendorId: vendor.id, categoryId },
        returnUrl: new URL(`/vendor/settings/profile?category_payment=${reference}`, url.origin).toString(),
        cancelUrl: new URL(`/vendor/settings/profile?category_payment_cancelled=${reference}`, url.origin).toString(),
        notifyUrl: new URL("/api/webhooks/payments", url.origin).toString(),
      });
      const { error: saveError } = await admin.from("vendor_category_subscriptions")
        .update({ checkout_url: checkout.redirectUrl, updated_at: new Date().toISOString() })
        .eq("id", inserted.id).eq("status", "pending_payment");
      if (saveError) throw saveError;
      return Response.json({ status: "pending_payment", reference, redirectUrl: checkout.redirectUrl }, { status: 201 });
    } catch (reason) {
      const { error: failError } = await admin.from("vendor_category_subscriptions")
        .update({ status: "cancelled", updated_at: new Date().toISOString() })
        .eq("id", inserted.id).eq("status", "pending_payment");
      if (failError) throw failError;
      throw reason;
    }
  } catch (error) {
    return toResponse(error);
  }
}
