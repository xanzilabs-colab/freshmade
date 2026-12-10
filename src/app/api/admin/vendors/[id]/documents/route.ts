import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { toResponse } from "@/lib/errors";
import { signedVendorPrivateDocument } from "@/lib/vendor-private-documents";
import { supabaseAdmin } from "@/lib/supabase/admin";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireRole("admin");
    const vendorId = z.string().uuid().parse((await context.params).id);
    const { data, error } = await supabaseAdmin().from("vendor_private")
      .select("id_doc_path,selfie_path,bank_proof_path").eq("vendor_id", vendorId).maybeSingle();
    if (error) throw error;
    const { data: acceptance, error: acceptanceError } = await supabaseAdmin().from("vendor_legal_acceptances")
      .select("selfie_path,accepted_at,selfie_captured_at,vendor_terms_sha256,food_safety_sha256")
      .eq("vendor_id", vendorId).order("accepted_at", { ascending: false }).limit(1).maybeSingle();
    if (acceptanceError) throw acceptanceError;
    const [idDocumentUrl, selfieUrl, bankProofUrl, legalAcceptanceSelfieUrl] = await Promise.all([
      signedVendorPrivateDocument(data?.id_doc_path ?? null),
      signedVendorPrivateDocument(data?.selfie_path ?? null),
      signedVendorPrivateDocument(data?.bank_proof_path ?? null),
      signedVendorPrivateDocument(acceptance?.selfie_path ?? null),
    ]);
    const { error: auditError } = await supabaseAdmin().from("admin_audit").insert({
      actor_id: user.id,
      action: "vendor_document_access_link_issued",
      target: vendorId,
      details: {
        idDocument: Boolean(idDocumentUrl),
        selfie: Boolean(selfieUrl),
        bankProof: Boolean(bankProofUrl),
        legalAcceptanceSelfie: Boolean(legalAcceptanceSelfieUrl),
        legalAcceptedAt: acceptance?.accepted_at ?? null,
      },
    });
    if (auditError) throw auditError;
    return Response.json({
      idDocumentUrl,
      selfieUrl,
      bankProofUrl,
      legalAcceptanceSelfieUrl,
      legalAcceptedAt: acceptance?.accepted_at ?? null,
      legalSelfieCapturedAt: acceptance?.selfie_captured_at ?? null,
      vendorTermsSha256: acceptance?.vendor_terms_sha256 ?? null,
      foodSafetySha256: acceptance?.food_safety_sha256 ?? null,
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return toResponse(error); }
}
