import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { decryptBankAccount } from "@/lib/crypto";
import { getPayments } from "@/lib/payments";
import { supabaseAdmin } from "@/lib/supabase/admin";

const AddCategory = z.object({
  categoryId: z.string().uuid(),
  subcategoryIds: z.array(z.string().uuid()).max(50).default([]),
});
const UpdateSubcategories = AddCategory;
const RemoveCategory = z.object({ categoryId: z.string().uuid() });

async function categoryChargeSettings(admin: ReturnType<typeof supabaseAdmin>) {
  const { data, error } = await admin.from("platform_settings")
    .select("key,value")
    .in("key", ["vendor_category_free_limit", "vendor_category_monthly_price_cents", "vendor_category_charge_extras"]);
  if (error) throw error;
  const settings = new Map((data ?? []).map((row) => [row.key, row.value]));
  const numberSetting = (key: string, fallback: number) => {
    const raw = settings.get(key);
    const value = typeof raw === "number" ? raw : Number(raw);
    return Number.isSafeInteger(value) && value >= 0 ? value : fallback;
  };
  return {
    freeLimit: numberSetting("vendor_category_free_limit", 3),
    monthlyPriceCents: numberSetting("vendor_category_monthly_price_cents", 4900),
    chargeExtras: settings.get("vendor_category_charge_extras") === true
      || settings.get("vendor_category_charge_extras") === "true",
  };
}

async function saveSubcategoryAssignments(
  admin: ReturnType<typeof supabaseAdmin>,
  vendorId: string,
  categoryId: string,
  subcategoryIds: string[],
) {
  const ids = [...new Set([categoryId, ...subcategoryIds])];
  const { data: previous, error: previousError } = await admin.from("categories")
    .select("id").eq("parent_id", categoryId);
  if (previousError) throw previousError;
  const categoryIds = [categoryId, ...(previous ?? []).map((category) => category.id)];
  const { error: deleteError } = await admin.from("vendor_category_assignments")
    .delete().eq("vendor_id", vendorId).in("category_id", categoryIds);
  if (deleteError) throw deleteError;
  const { error: insertError } = await admin.from("vendor_category_assignments")
    .insert(ids.map((id) => ({ vendor_id: vendorId, category_id: id })));
  if (insertError) throw insertError;
}

async function startCategoryCheckout(
  request: Request,
  user: { email?: string; user_metadata?: Record<string, unknown> },
  vendor: { id: string; business_name: string; email: string | null; whatsapp_e164: string },
  categoryId: string,
) {
  const admin = supabaseAdmin();
  const { data: membership, error: membershipError } = await admin.from("vendor_category_memberships")
    .select("status,is_main").eq("vendor_id", vendor.id).eq("category_id", categoryId).maybeSingle();
  if (membershipError) throw membershipError;
  if (!membership || membership.is_main || membership.status !== "pending_payment") {
    throw new HttpError(409, "This category is not ready for a paid unlock.");
  }
  const { data: priorCharge, error: priorError } = await admin.from("vendor_category_subscriptions")
    .select("reference,status").eq("vendor_id", vendor.id).eq("category_id", categoryId)
    .in("status", ["pending_payment", "activating", "active", "past_due", "cancel_at_period_end"])
    .maybeSingle();
  if (priorError) throw priorError;
  if (priorCharge) {
    if (priorCharge.status === "pending_payment") {
      return Response.json({ status: "pending_payment", reference: priorCharge.reference }, { status: 202 });
    }
    if (priorCharge.status !== "active") throw new HttpError(409, "A category payment is already being processed.");
    return Response.json({ status: "active" });
  }
  const settings = await categoryChargeSettings(admin);
  if (!settings.chargeExtras) {
    const { error } = await admin.from("vendor_category_memberships").update({
      status: "active", updated_at: new Date().toISOString(),
    }).eq("vendor_id", vendor.id).eq("category_id", categoryId).eq("status", "pending_payment");
    if (error) throw error;
    return Response.json({ status: "active" });
  }
  const email = user.email ?? vendor.email;
  if (!email) throw new HttpError(400, "Add an email address before paying for a category.");
  const reference = randomUUID();
  const { data: inserted, error: insertError } = await admin.from("vendor_category_subscriptions").insert({
    vendor_id: vendor.id,
    category_id: categoryId,
    reference,
    amount_cents: settings.monthlyPriceCents,
    status: "pending_payment",
  }).select("id").single();
  if (insertError?.code === "23505") throw new HttpError(409, "A category checkout is already active. Refresh and try again.");
  if (insertError) throw insertError;
  const url = new URL(request.url);
  const provider = getPayments();
  if (provider.name !== "paystack") throw new HttpError(503, "Extra categories require Paystack card billing.");
  try {
    const checkout = await provider.createCheckout({
      groupId: reference,
      reference,
      amountCents: settings.monthlyPriceCents,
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
    const { error: updateError } = await admin.from("vendor_category_subscriptions")
      .update({ checkout_url: checkout.redirectUrl, updated_at: new Date().toISOString() })
      .eq("id", inserted.id).eq("status", "pending_payment");
    if (updateError) throw updateError;
    return Response.json({ status: "pending_payment", reference, redirectUrl: checkout.redirectUrl }, { status: 201 });
  } catch (reason) {
    const { error: failError } = await admin.from("vendor_category_subscriptions")
      .update({ status: "cancelled", updated_at: new Date().toISOString() })
      .eq("id", inserted.id).eq("status", "pending_payment");
    if (failError) throw failError;
    throw reason;
  }
}

export async function GET() {
  try {
    const { vendor } = await requireVendor();
    const admin = supabaseAdmin();
    const [{ data: categories, error: categoriesError }, { data: memberships, error: membershipError }, settings] = await Promise.all([
      admin.from("categories").select("id,slug,name,parent_id,is_active,is_restricted").eq("is_active", true).order("sort_order"),
      admin.from("vendor_category_memberships")
        .select("category_id,status,is_main,notice_until,paid_through,past_due_since,created_at")
        .eq("vendor_id", vendor.id).neq("status", "removed").order("created_at"),
      categoryChargeSettings(admin),
    ]);
    if (categoriesError) throw categoriesError;
    if (membershipError) throw membershipError;
    const membershipIds = (memberships ?? []).map((membership) => membership.category_id);
    const { data: assignments, error: assignmentError } = membershipIds.length
      ? await admin.from("vendor_category_assignments").select("category_id").eq("vendor_id", vendor.id)
      : { data: [], error: null };
    if (assignmentError) throw assignmentError;
    const selectedSubcategoryIds = new Set((assignments ?? []).map((assignment) => assignment.category_id));
    const { data: documents, error: documentError } = await admin.from("vendor_category_documents")
      .select("category_id,status,review_reason,document_path")
      .eq("vendor_id", vendor.id);
    if (documentError) throw documentError;
    const membershipById = new Map((memberships ?? []).map((membership) => [membership.category_id, membership]));
    const documentById = new Map((documents ?? []).map((document) => [document.category_id, document]));
    return Response.json({
      categories: (categories ?? []).map((category) => ({
        ...category,
        selected: membershipById.has(category.id) || selectedSubcategoryIds.has(category.id),
      })),
      memberships: (memberships ?? []).map((membership) => ({
        ...membership,
        category: (categories ?? []).find((category) => category.id === membership.category_id) ?? null,
        subcategoryIds: (categories ?? []).filter((category) =>
          category.parent_id === membership.category_id && selectedSubcategoryIds.has(category.id),
        ).map((category) => category.id),
        documentStatus: documentById.get(membership.category_id)?.status ?? null,
        documentReason: documentById.get(membership.category_id)?.review_reason ?? null,
        hasDocument: Boolean(documentById.get(membership.category_id)?.document_path),
      })),
      settings,
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const { user, vendor } = await requireVendor();
    const input = AddCategory.parse(await request.json());
    const admin = supabaseAdmin();
    const [{ data: category, error: categoryError }, { data: allMemberships, error: currentError }, settings] = await Promise.all([
      admin.from("categories").select("id,parent_id,is_active,is_restricted,name").eq("id", input.categoryId).maybeSingle(),
      admin.from("vendor_category_memberships").select("category_id,is_main,status")
        .eq("vendor_id", vendor.id),
      categoryChargeSettings(admin),
    ]);
    if (categoryError) throw categoryError;
    if (currentError) throw currentError;
    if (!category || category.parent_id || !category.is_active) throw new HttpError(400, "Choose an active main category.");
    const current = (allMemberships ?? []).filter((membership) => membership.status !== "removed");
    const existingMembership = (allMemberships ?? []).find((membership) => membership.category_id === category.id);
    if (existingMembership && existingMembership.status !== "removed") {
      throw new HttpError(409, "This category is already on your profile.");
    }
    const uniqueSubcategoryIds = [...new Set(input.subcategoryIds)];
    if (uniqueSubcategoryIds.length !== input.subcategoryIds.length) throw new HttpError(400, "Remove duplicate subcategories.");
    const [{ data: children, error: childError }, { data: selected, error: selectedError }] = await Promise.all([
      admin.from("categories").select("id,is_active").eq("parent_id", category.id).eq("is_active", true),
      uniqueSubcategoryIds.length
        ? admin.from("categories").select("id,parent_id,is_active").in("id", uniqueSubcategoryIds)
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (childError) throw childError;
    if (selectedError) throw selectedError;
    if ((selected ?? []).length !== uniqueSubcategoryIds.length
      || (selected ?? []).some((subcategory) => subcategory.parent_id !== category.id || !subcategory.is_active)) {
      throw new HttpError(400, "Choose only active subcategories within this category.");
    }
    if ((children ?? []).length && !uniqueSubcategoryIds.length) {
      throw new HttpError(400, "Choose at least one subcategory for this category.");
    }
    const totalAfterAdd = (current?.length ?? 0) + 1;
    const requiresPayment = settings.chargeExtras && totalAfterAdd > settings.freeLimit;
    if (requiresPayment && !user.email && !vendor.email) {
      throw new HttpError(400, "Add an email address before paying for an extra category.");
    }
    const status = category.is_restricted ? "pending_review" : requiresPayment ? "pending_payment" : "active";
    const memberResult = existingMembership
      ? await admin.from("vendor_category_memberships").update({
        status, is_main: false, notice_until: null, past_due_since: null, updated_at: new Date().toISOString(),
      }).eq("vendor_id", vendor.id).eq("category_id", category.id)
      : await admin.from("vendor_category_memberships").insert({
        vendor_id: vendor.id, category_id: category.id, status, is_main: false,
      });
    const memberError = memberResult.error;
    if (memberError) throw memberError;
    await saveSubcategoryAssignments(admin, vendor.id, category.id, uniqueSubcategoryIds);
    if (category.is_restricted) {
      return Response.json({ status: "pending_review", requiresDocument: true }, { status: 201 });
    }
    if (requiresPayment) return startCategoryCheckout(request, user, vendor, category.id);
    return Response.json({ status: "active" }, { status: 201 });
  } catch (error) {
    return toResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const { vendor } = await requireVendor();
    const input = UpdateSubcategories.parse(await request.json());
    const admin = supabaseAdmin();
    const { data: membership, error: membershipError } = await admin.from("vendor_category_memberships")
      .select("is_main,status").eq("vendor_id", vendor.id).eq("category_id", input.categoryId).maybeSingle();
    if (membershipError) throw membershipError;
    if (!membership || membership.status === "removed") throw new HttpError(404, "Category not found.");
    const { data: category, error: categoryError } = await admin.from("categories")
      .select("id,is_active").eq("id", input.categoryId).is("parent_id", null).maybeSingle();
    if (categoryError) throw categoryError;
    if (!category?.is_active) throw new HttpError(400, "This category is not active.");
    const selectedIds = [...new Set(input.subcategoryIds)];
    if (selectedIds.length !== input.subcategoryIds.length) throw new HttpError(400, "Remove duplicate subcategories.");
    const [{ data: children, error: childrenError }, { data: selected, error: selectedError }] = await Promise.all([
      admin.from("categories").select("id").eq("parent_id", input.categoryId).eq("is_active", true),
      selectedIds.length
        ? admin.from("categories").select("id,parent_id,is_active").in("id", selectedIds)
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (childrenError) throw childrenError;
    if (selectedError) throw selectedError;
    if ((selected ?? []).length !== selectedIds.length
      || (selected ?? []).some((subcategory) => subcategory.parent_id !== input.categoryId || !subcategory.is_active)) {
      throw new HttpError(400, "Choose only active subcategories within this category.");
    }
    if ((children ?? []).length && !selectedIds.length) throw new HttpError(400, "Keep at least one active subcategory selected.");
    await saveSubcategoryAssignments(admin, vendor.id, input.categoryId, selectedIds);
    return Response.json({ saved: true });
  } catch (error) {
    return toResponse(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const { vendor } = await requireVendor();
    const input = RemoveCategory.parse(await request.json());
    const admin = supabaseAdmin();
    const { data: membership, error } = await admin.from("vendor_category_memberships")
      .select("is_main,status").eq("vendor_id", vendor.id).eq("category_id", input.categoryId).maybeSingle();
    if (error) throw error;
    if (!membership) throw new HttpError(404, "Category not found.");
    if (membership.is_main) throw new HttpError(409, "Your main category cannot be removed. Contact admin to request a change.");
    const { data: subscription, error: subscriptionReadError } = await admin.from("vendor_category_subscriptions")
      .select("id,status,subscription_code,email_token_enc")
      .eq("vendor_id", vendor.id).eq("category_id", input.categoryId)
      .in("status", ["pending_payment", "activating", "active", "past_due"]).maybeSingle();
    if (subscriptionReadError) throw subscriptionReadError;
    if (subscription && ["pending_payment", "activating"].includes(subscription.status)) {
      throw new HttpError(409, "Finish or cancel the pending Paystack checkout before removing this category.");
    }
    if (subscription && ["active", "past_due"].includes(subscription.status)) {
      const provider = getPayments();
      if (!provider.cancelSubscription || !subscription.subscription_code || !subscription.email_token_enc) {
        throw new HttpError(503, "This category's recurring Paystack subscription cannot be cancelled automatically. Contact support.");
      }
      await provider.cancelSubscription({
        subscriptionCode: subscription.subscription_code,
        emailToken: decryptBankAccount(subscription.email_token_enc),
      });
      const { error: subscriptionError } = await admin.from("vendor_category_subscriptions").update({
        status: "cancelled",
        cancel_requested_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }).eq("id", subscription.id).in("status", ["active", "past_due"]);
      if (subscriptionError) throw subscriptionError;
    }
    const { error: memberError } = await admin.from("vendor_category_memberships").update({
      status: "removed", updated_at: new Date().toISOString(),
    }).eq("vendor_id", vendor.id).eq("category_id", input.categoryId);
    if (memberError) throw memberError;
    return Response.json({ removed: true });
  } catch (error) {
    return toResponse(error);
  }
}
