import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { oneRelation } from "@/lib/supabase/relations";

const Action = z.object({ vendorId: z.string().uuid(), action: z.enum(["approve", "suspend", "return_to_draft"]), note: z.string().max(500).optional() });
export async function GET() {
  try {
    await requireRole("admin");
    const { data, error } = await supabaseAdmin().from("vendors").select("id,business_name,slug,status,whatsapp_e164,created_at,compliance_documents_due_at,categories(name),vendor_private(location_confirmed_at,bank_name,id_doc_path,selfie_path,bank_proof_path)").order("created_at", { ascending: false });
    if (error) throw error;
    return Response.json({ vendors: (data ?? []).map((vendor) => {
      const privateDetails = oneRelation(vendor.vendor_private);
      return {
        ...vendor,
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
    const status = input.action === "approve" ? "active" : input.action === "suspend" ? "suspended" : "draft";
    const admin = supabaseAdmin();
    if (input.action === "approve") {
      const { data: documents, error: documentError } = await admin.from("vendor_private")
        .select("id_doc_path,selfie_path,bank_proof_path").eq("vendor_id", input.vendorId).maybeSingle();
      if (documentError) throw documentError;
      if (!documents?.id_doc_path || !documents.selfie_path || !documents.bank_proof_path) {
        throw new HttpError(409, "This vendor needs an ID document, a front-facing selfie, and proof of account before approval.");
      }
    }
    const { data: vendor, error } = await admin.from("vendors").update({
      status,
      is_checked_in: false,
      ...(input.action === "approve" ? { compliance_documents_due_at: null } : {}),
    }).eq("id", input.vendorId).select("id,status").single();
    if (error) throw error;
    if (input.action === "approve") {
      const { error: verifyError } = await admin.from("vendor_private").update({ location_verified_by: user.id }).eq("vendor_id", input.vendorId);
      if (verifyError) throw verifyError;
    }
    const { error: auditError } = await admin.from("admin_audit").insert({ actor_id: user.id, action: input.action, target: input.vendorId, details: { note: input.note ?? null } });
    if (auditError) throw auditError;
    return Response.json({ vendor });
  } catch (error) { return toResponse(error); }
}
