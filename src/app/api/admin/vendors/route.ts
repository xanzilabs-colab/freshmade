import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { oneRelation } from "@/lib/supabase/relations";
import { vendorLegalDocumentHashes } from "@/lib/vendor-legal-acceptance";

const VendorId = z.string().uuid();
const Action = z.discriminatedUnion("action", [
  z.object({ vendorId: VendorId, action: z.literal("approve"), note: z.string().trim().max(500).optional() }),
  z.object({ vendorId: VendorId, action: z.literal("suspend"), reason: z.string().trim().min(1).max(500) }),
  z.object({ vendorId: VendorId, action: z.literal("revoke"), reason: z.string().trim().min(1).max(500) }),
  z.object({ vendorId: VendorId, action: z.literal("reject"), reason: z.string().trim().min(1).max(500) }),
  z.object({ vendorId: VendorId, action: z.literal("reinstate"), note: z.string().trim().max(500).optional() }),
  z.object({ vendorId: VendorId, action: z.literal("return_to_draft"), note: z.string().trim().max(500).optional() }),
  z.object({ vendorId: VendorId, action: z.literal("set_platform_managed"), platformManaged: z.boolean() }),
]);
type VendorMetric = {
  vendor_id: string;
  order_count: number;
  completed_order_count: number;
  completion_rate: number;
  completed_sales_cents: number;
  recorded_fee_cents: number;
};
function isVendorMetric(value: unknown): value is VendorMetric {
  if (!value || typeof value !== "object") return false;
  const metric = value as Record<string, unknown>;
  return typeof metric.vendor_id === "string"
    && typeof metric.order_count === "number"
    && typeof metric.completed_order_count === "number"
    && typeof metric.completion_rate === "number"
    && typeof metric.completed_sales_cents === "number"
    && typeof metric.recorded_fee_cents === "number";
}

export async function GET() {
  try {
    await requireRole("admin");
    const admin = supabaseAdmin();
    const [vendorsResult, metricsResult] = await Promise.all([
      admin.from("vendors").select("id,business_name,slug,status,status_reason,status_changed_at,proxy_approved_at,whatsapp_e164,created_at,compliance_documents_due_at,fee_plan,is_demo,platform_managed,agreed_to_vendor_terms,agreed_to_food_safety,legal_signature_timestamp,categories!vendors_category_id_fkey(name),vendor_private(location_confirmed_at,bank_name,id_doc_path,selfie_path,bank_proof_path)").order("created_at", { ascending: false }),
      admin.rpc("admin_vendor_metrics"),
    ]);
    if (vendorsResult.error) throw vendorsResult.error;
    if (metricsResult.error) throw metricsResult.error;
    if (!Array.isArray(metricsResult.data) || !metricsResult.data.every(isVendorMetric)) {
      throw new Error("Vendor metrics returned an invalid response.");
    }
    const metrics = new Map(metricsResult.data.map((metric) => [metric.vendor_id, metric]));
    return Response.json({ vendors: (vendorsResult.data ?? []).map((vendor) => {
      const privateDetails = oneRelation(vendor.vendor_private);
      const vendorMetrics = metrics.get(vendor.id);
      if (!vendorMetrics) throw new Error("Vendor metrics are missing for a listed vendor.");
      return {
        ...vendor,
        metrics: vendorMetrics,
        vendor_private: privateDetails ? {
          location_confirmed_at: privateDetails.location_confirmed_at,
          bank_name: privateDetails.bank_name,
          hasIdDocument: Boolean(privateDetails.id_doc_path),
          hasSelfie: Boolean(privateDetails.selfie_path),
          hasBankProof: Boolean(privateDetails.bank_proof_path),
        } : null,
      };
    }) });
  } catch (error) { return toResponse(error); }
}
export async function POST(request: Request) {
  try {
    const user = await requireRole("admin");
    const input = Action.parse(await request.json());
    const admin = supabaseAdmin();
    const { data: current, error: currentError } = await admin.from("vendors")
      .select("id,status,is_demo,platform_managed,agreed_to_vendor_terms,agreed_to_food_safety,legal_signature_timestamp").eq("id", input.vendorId).maybeSingle();
    if (currentError) throw currentError;
    if (!current) throw new HttpError(404, "Vendor not found.");
    if (input.action === "set_platform_managed") {
      if (current.platform_managed && !input.platformManaged) {
        const { count, error: activeOrdersError } = await admin.from("orders").select("id", { count: "exact", head: true })
          .eq("vendor_id", input.vendorId)
          .in("status", ["confirmed", "awaiting_vendor", "preparing", "ready", "picked_up", "out_for_delivery"]);
        if (activeOrdersError) throw activeOrdersError;
        if ((count ?? 0) > 0) throw new HttpError(409, "Complete all active orders before turning off platform-managed handling.");
      }
      const { data: vendor, error } = await admin.from("vendors").update({ platform_managed: input.platformManaged })
        .eq("id", input.vendorId).select("id,platform_managed").single();
      if (error) throw error;
      const { error: auditError } = await admin.from("admin_audit").insert({
        actor_id: user.id,
        action: input.action,
        target: input.vendorId,
        details: { previousPlatformManaged: current.platform_managed, platformManaged: input.platformManaged },
      });
      if (auditError) throw auditError;
      return Response.json({ vendor });
    }
    if (input.action === "approve" && !["pending_review", "proxy_approved"].includes(current.status)) throw new HttpError(409, "Only vendors awaiting final review can be approved.");
    if (["approve", "reinstate"].includes(input.action) && !current.is_demo && !(
      current.agreed_to_vendor_terms
      && current.agreed_to_food_safety
      && current.legal_signature_timestamp
    )) {
      throw new HttpError(409, "This vendor must accept both legal agreements before approval or reinstatement.");
    }
    if (["approve", "reinstate"].includes(input.action) && !current.is_demo && current.legal_signature_timestamp) {
      const { data: legalAcceptance, error: legalAcceptanceError } = await admin.from("vendor_legal_acceptances")
        .select("id,vendor_terms_sha256,food_safety_sha256")
        .eq("vendor_id", input.vendorId)
        .eq("accepted_at", current.legal_signature_timestamp)
        .limit(1)
        .maybeSingle();
      if (legalAcceptanceError) throw legalAcceptanceError;
      const currentHashes = vendorLegalDocumentHashes();
      if (!legalAcceptance
        || legalAcceptance.vendor_terms_sha256 !== currentHashes.vendorTerms
        || legalAcceptance.food_safety_sha256 !== currentHashes.foodSafety) {
        throw new HttpError(409, "This vendor must record a selfie with the current legal agreements before approval or reinstatement.");
      }
    }
    if (input.action === "suspend" && !["active", "proxy_approved", "pending_review"].includes(current.status)) throw new HttpError(409, "Only active or pending vendors can be suspended.");
    if (input.action === "revoke" && current.status === "revoked") throw new HttpError(409, "This vendor account is already revoked.");
    if (input.action === "reject" && !["proxy_approved", "pending_review"].includes(current.status)) throw new HttpError(409, "Only vendors awaiting final review can be rejected.");
    if (input.action === "reinstate" && !["suspended", "revoked", "rejected"].includes(current.status)) throw new HttpError(409, "Only suspended, revoked, or rejected vendors can be reinstated.");
    if (input.action === "return_to_draft" && current.status !== "pending_review") throw new HttpError(409, "Only vendors awaiting review can be returned to draft.");
    if (input.action === "approve") {
      const { data: documents, error: documentError } = await admin.from("vendor_private")
        .select("id_doc_path,selfie_path,bank_proof_path").eq("vendor_id", input.vendorId).maybeSingle();
      if (documentError) throw documentError;
      if (!documents?.id_doc_path || !documents.selfie_path || !documents.bank_proof_path) {
        throw new HttpError(409, "This vendor needs an ID document, a front-facing selfie, and proof of account before approval.");
      }
    }
    const status = input.action === "approve" || input.action === "reinstate"
      ? "active"
      : input.action === "reject"
        ? "rejected"
        : input.action === "suspend"
          ? "suspended"
          : input.action === "revoke"
            ? "revoked"
            : "draft";
    const reason = "reason" in input ? input.reason : null;
    const note = "note" in input ? input.note ?? null : reason;
    const { data: vendor, error } = await admin.from("vendors").update({
      status,
      is_checked_in: false,
      status_reason: reason,
      status_changed_at: new Date().toISOString(),
      ...(input.action === "approve" ? { compliance_documents_due_at: null } : {}),
    }).eq("id", input.vendorId).select("id,status").single();
    if (error?.message.includes("vendor_legal_agreements_required")) {
      throw new HttpError(409, "This vendor must accept both legal agreements before approval or reinstatement.");
    }
    if (error) throw error;
    if (input.action === "approve") {
      const { error: verifyError } = await admin.from("vendor_private").update({ location_verified_by: user.id }).eq("vendor_id", input.vendorId);
      if (verifyError) throw verifyError;
    }
    const { error: auditError } = await admin.from("admin_audit").insert({
      actor_id: user.id,
      action: input.action,
      target: input.vendorId,
      details: { note, previousStatus: current.status, newStatus: status },
    });
    if (auditError) throw auditError;
    return Response.json({ vendor });
  } catch (error) { return toResponse(error); }
}
