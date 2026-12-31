import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { signedVendorPrivateDocument } from "@/lib/vendor-private-documents";

const Action = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("save_settings"),
    freeLimit: z.number().int().min(1).max(100),
    monthlyPriceCents: z.number().int().min(1).max(10_000_000),
    chargeExtras: z.boolean(),
  }),
  z.object({
    action: z.literal("set_restricted"),
    categoryId: z.string().uuid(),
    restricted: z.boolean(),
  }),
  z.object({
    action: z.literal("review"),
    vendorId: z.string().uuid(),
    categoryId: z.string().uuid(),
    decision: z.enum(["approve", "reject", "revoke"]),
    reason: z.string().trim().min(3).max(500),
  }),
]);

function settingNumber(value: unknown, fallback: number) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : fallback;
}

export async function GET() {
  try {
    await requireRole("admin");
    const admin = supabaseAdmin();
    const [{ data: settingsRows, error: settingsError }, { data: categories, error: categoriesError },
      { data: memberships, error: membershipsError }, { data: documents, error: documentsError }] = await Promise.all([
      admin.from("platform_settings").select("key,value")
        .in("key", ["vendor_category_free_limit", "vendor_category_monthly_price_cents", "vendor_category_charge_extras"]),
      admin.from("categories").select("id,slug,name,parent_id,is_active,is_restricted").order("sort_order"),
      admin.from("vendor_category_memberships")
        .select("vendor_id,category_id,status,is_main,notice_until,paid_through,past_due_since,created_at,vendors(business_name)")
        .neq("status", "removed").order("created_at"),
      admin.from("vendor_category_documents")
        .select("vendor_id,category_id,document_path,status,review_reason,reviewed_at"),
    ]);
    if (settingsError) throw settingsError;
    if (categoriesError) throw categoriesError;
    if (membershipsError) throw membershipsError;
    if (documentsError) throw documentsError;
    const settings = new Map((settingsRows ?? []).map((row) => [row.key, row.value]));
    const documentByKey = new Map((documents ?? []).map((row) => [`${row.vendor_id}:${row.category_id}`, row]));
    const reviewQueue = await Promise.all((memberships ?? []).filter((row) => row.status === "pending_review"
      || row.status === "rejected" || row.status === "past_due").map(async (membership) => {
      const document = documentByKey.get(`${membership.vendor_id}:${membership.category_id}`);
      return {
        ...membership,
        category: (categories ?? []).find((category) => category.id === membership.category_id) ?? null,
        document: document ? {
          status: document.status,
          reason: document.review_reason,
          url: await signedVendorPrivateDocument(document.document_path, 120),
        } : null,
      };
    }));
    return Response.json({
      settings: {
        freeLimit: settingNumber(settings.get("vendor_category_free_limit"), 3),
        monthlyPriceCents: settingNumber(settings.get("vendor_category_monthly_price_cents"), 4900),
        chargeExtras: settings.get("vendor_category_charge_extras") === true
          || settings.get("vendor_category_charge_extras") === "true",
      },
      categories: categories ?? [],
      reviewQueue,
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireRole("admin");
    const input = Action.parse(await request.json());
    const admin = supabaseAdmin();

    if (input.action === "save_settings") {
      const { data: previousRows, error: previousError } = await admin.from("platform_settings")
        .select("key,value").in("key", ["vendor_category_free_limit", "vendor_category_monthly_price_cents", "vendor_category_charge_extras"]);
      if (previousError) throw previousError;
      const previous = new Map((previousRows ?? []).map((row) => [row.key, row.value]));
      const wasEnabled = previous.get("vendor_category_charge_extras") === true
        || previous.get("vendor_category_charge_extras") === "true";
      const now = new Date();
      const values = [
        { key: "vendor_category_free_limit", value: input.freeLimit },
        { key: "vendor_category_monthly_price_cents", value: input.monthlyPriceCents },
        { key: "vendor_category_charge_extras", value: input.chargeExtras },
      ];
      const { error } = await admin.from("platform_settings").upsert(values, { onConflict: "key" });
      if (error) throw error;
      if (input.chargeExtras && !wasEnabled) {
        const { data: memberships, error: membershipError } = await admin.from("vendor_category_memberships")
          .select("vendor_id,category_id,is_main,created_at,status")
          .eq("status", "active").order("is_main", { ascending: false }).order("created_at");
        if (membershipError) throw membershipError;
        const byVendor = new Map<string, typeof memberships>();
        for (const membership of memberships ?? []) {
          byVendor.set(membership.vendor_id, [...(byVendor.get(membership.vendor_id) ?? []), membership]);
        }
        const deadline = new Date(now.getTime() + 30 * 24 * 60 * 60_000).toISOString();
        const noticeUpdates = [...byVendor.values()].flatMap((rows) =>
          rows.slice(input.freeLimit).map((membership) => admin.from("vendor_category_memberships")
            .update({ notice_until: deadline, updated_at: now.toISOString() })
            .eq("vendor_id", membership.vendor_id).eq("category_id", membership.category_id).eq("status", "active")));
        const results = await Promise.all(noticeUpdates);
        const failed = results.find((result) => result.error);
        if (failed?.error) throw failed.error;
        const { error: enabledAtError } = await admin.from("platform_settings").upsert({
          key: "vendor_category_charge_enabled_at",
          value: now.toISOString(),
        }, { onConflict: "key" });
        if (enabledAtError) throw enabledAtError;
      } else if (!input.chargeExtras && wasEnabled) {
        const { error: unlockError } = await admin.from("vendor_category_memberships")
          .update({ status: "active", notice_until: null, past_due_since: null, updated_at: now.toISOString() })
          .in("status", ["locked", "past_due"]);
        if (unlockError) throw unlockError;
      }
      const { error: auditError } = await admin.from("admin_audit").insert({
        actor_id: user.id,
        action: "vendor_category_billing_settings_updated",
        target: "platform_settings",
        details: { previous: Object.fromEntries(previous), next: input },
      });
      if (auditError) throw auditError;
      return Response.json({ saved: true });
    }

    if (input.action === "set_restricted") {
      const { data: category, error: categoryError } = await admin.from("categories")
        .select("id,parent_id,is_restricted").eq("id", input.categoryId).maybeSingle();
      if (categoryError) throw categoryError;
      if (!category) throw new HttpError(404, "Category not found.");
      const { error } = await admin.from("categories").update({ is_restricted: input.restricted }).eq("id", input.categoryId);
      if (error) throw error;
      let rootIsRestricted = input.restricted;
      if (!category.parent_id) {
        const { error: childFlagsError } = await admin.from("categories")
          .update({ is_restricted: input.restricted }).eq("parent_id", category.id);
        if (childFlagsError) throw childFlagsError;
      } else {
        const { data: restrictedChildren, error: restrictedChildrenError } = await admin.from("categories")
          .select("id").eq("parent_id", category.parent_id).eq("is_restricted", true);
        if (restrictedChildrenError) throw restrictedChildrenError;
        rootIsRestricted = input.restricted || (restrictedChildren ?? []).length > 0;
        const { error: parentFlagError } = await admin.from("categories")
          .update({ is_restricted: rootIsRestricted }).eq("id", category.parent_id);
        if (parentFlagError) throw parentFlagError;
      }
      const rootCategoryId = category.parent_id ?? category.id;
      const { error: memberError } = await admin.from("vendor_category_memberships")
        .update({
          status: rootIsRestricted ? "pending_review" : "active",
          updated_at: new Date().toISOString(),
        })
        .eq("category_id", rootCategoryId).in("status", ["active", "pending_review"]);
      if (memberError) throw memberError;
      const { error: auditError } = await admin.from("admin_audit").insert({
        actor_id: user.id,
        action: "vendor_category_restriction_updated",
        target: input.categoryId,
        details: { previousRestricted: category.is_restricted, restricted: input.restricted },
      });
      if (auditError) throw auditError;
      return Response.json({ saved: true });
    }

    const { data: membership, error: membershipError } = await admin.from("vendor_category_memberships")
      .select("status,is_main").eq("vendor_id", input.vendorId).eq("category_id", input.categoryId).maybeSingle();
    if (membershipError) throw membershipError;
    if (!membership) throw new HttpError(404, "Vendor category not found.");
    const { data: document, error: documentError } = await admin.from("vendor_category_documents")
      .select("status").eq("vendor_id", input.vendorId).eq("category_id", input.categoryId).maybeSingle();
    if (documentError) throw documentError;
    if (input.decision === "approve" && !document) throw new HttpError(409, "Upload the required supporting document before approval.");

    let status: "active" | "pending_payment" | "rejected";
    if (input.decision !== "approve") status = "rejected";
    else {
      const [{ data: settingRows, error: settingsError }, { data: memberRows, error: memberRowsError }] = await Promise.all([
        admin.from("platform_settings").select("key,value")
          .in("key", ["vendor_category_free_limit", "vendor_category_charge_extras"]),
        admin.from("vendor_category_memberships").select("category_id,status")
          .eq("vendor_id", input.vendorId).neq("status", "removed"),
      ]);
      if (settingsError) throw settingsError;
      if (memberRowsError) throw memberRowsError;
      const settings = new Map((settingRows ?? []).map((row) => [row.key, row.value]));
      const freeLimit = settingNumber(settings.get("vendor_category_free_limit"), 3);
      const chargeExtras = settings.get("vendor_category_charge_extras") === true
        || settings.get("vendor_category_charge_extras") === "true";
      status = !membership.is_main && chargeExtras && (memberRows ?? []).length > freeLimit ? "pending_payment" : "active";
    }
    const { error: documentUpdateError } = await admin.from("vendor_category_documents").update({
      status: input.decision === "approve" ? "approved" : input.decision === "reject" ? "rejected" : "revoked",
      review_reason: input.reason,
      reviewed_by: user.id,
      reviewed_at: new Date().toISOString(),
    }).eq("vendor_id", input.vendorId).eq("category_id", input.categoryId);
    if (documentUpdateError) throw documentUpdateError;
    const { error: membershipUpdateError } = await admin.from("vendor_category_memberships").update({
      status,
      updated_at: new Date().toISOString(),
    }).eq("vendor_id", input.vendorId).eq("category_id", input.categoryId);
    if (membershipUpdateError) throw membershipUpdateError;
    const { error: auditError } = await admin.from("admin_audit").insert({
      actor_id: user.id,
      action: `vendor_category_${input.decision === "reject" ? "rejected" : input.decision === "revoke" ? "revoked" : "approved"}`,
      target: `${input.vendorId}:${input.categoryId}`,
      details: { reason: input.reason },
    });
    if (auditError) throw auditError;
    return Response.json({ saved: true, status });
  } catch (error) {
    return toResponse(error);
  }
}
