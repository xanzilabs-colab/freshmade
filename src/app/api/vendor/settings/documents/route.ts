import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { prepareVendorPrivateDocumentUpload, signedVendorPrivateDocument } from "@/lib/vendor-private-documents";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { onlyPayShapEnabled } from "@/lib/env";

const Kind = z.enum(["id_document", "selfie", "bank_proof"]);
const UploadRequest = z.object({ kind: Kind, mime: z.string().max(100), size: z.number().int().positive() });

export async function GET() {
  try {
    const { vendor } = await requireVendor();
    const { data, error } = await supabaseAdmin().from("vendor_private")
      .select("id_doc_path,selfie_path,bank_proof_path").eq("vendor_id", vendor.id).maybeSingle();
    if (error) throw error;
    const onlyPayShap = onlyPayShapEnabled();
    const [idDocumentUrl, selfieUrl, bankProofUrl] = await Promise.all([
      signedVendorPrivateDocument(data?.id_doc_path ?? null),
      signedVendorPrivateDocument(data?.selfie_path ?? null),
      onlyPayShap ? Promise.resolve(null) : signedVendorPrivateDocument(data?.bank_proof_path ?? null),
    ]);
    return Response.json({
      idDocumentOnFile: Boolean(data?.id_doc_path),
      selfieOnFile: Boolean(data?.selfie_path),
      bankProofOnFile: onlyPayShap ? false : Boolean(data?.bank_proof_path),
      idDocumentUrl,
      selfieUrl,
      bankProofUrl,
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return toResponse(error); }
}

export async function POST(request: Request) {
  try {
    const { vendor } = await requireVendor();
    const input = UploadRequest.parse(await request.json());
    if (onlyPayShapEnabled() && input.kind === "bank_proof") {
      throw new HttpError(409, "Proof of account is disabled in PayShap-only mode.");
    }
    const upload = await prepareVendorPrivateDocumentUpload(vendor.id, input.kind, input.mime, input.size);
    return Response.json({ ...upload, kind: input.kind });
  } catch (error) { return toResponse(error); }
}
