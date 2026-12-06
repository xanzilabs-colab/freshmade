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
    const [idDocumentUrl, selfieUrl, bankProofUrl] = await Promise.all([
      signedVendorPrivateDocument(data?.id_doc_path ?? null),
      signedVendorPrivateDocument(data?.selfie_path ?? null),
      signedVendorPrivateDocument(data?.bank_proof_path ?? null),
    ]);
    const { error: auditError } = await supabaseAdmin().from("admin_audit").insert({
      actor_id: user.id,
      action: "vendor_document_access_link_issued",
      target: vendorId,
      details: { idDocument: Boolean(idDocumentUrl), selfie: Boolean(selfieUrl), bankProof: Boolean(bankProofUrl) },
    });
    if (auditError) throw auditError;
    return Response.json({ idDocumentUrl, selfieUrl, bankProofUrl }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return toResponse(error); }
}
