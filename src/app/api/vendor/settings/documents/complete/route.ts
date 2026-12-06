import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { attachVendorPrivateDocument } from "@/lib/vendor-private-documents";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Input = z.object({ kind: z.enum(["id_document", "selfie", "bank_proof"]), path: z.string().min(1).max(500) });

export async function POST(request: Request) {
  try {
    const { vendor } = await requireVendor();
    const input = Input.parse(await request.json());
    const prefix = `${vendor.id}/compliance/${input.kind}/`;
    if (!input.path.startsWith(prefix)) throw new HttpError(400, "That upload does not belong to this vendor or document type.");
    const { data: file, error } = await supabaseAdmin().storage.from("vendor-private").download(input.path);
    if (error) throw error;
    if (!file) throw new HttpError(400, "The uploaded file could not be found.");
    await attachVendorPrivateDocument(vendor.id, input.kind, input.path, Buffer.from(await file.arrayBuffer()), file.type);
    return Response.json({ uploaded: true, kind: input.kind });
  } catch (error) { return toResponse(error); }
}
