import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { validateVendorPrivateDocument } from "@/lib/vendor-private-documents";

const Input = z.object({ kind: z.literal("id_document"), path: z.string().min(1).max(500) });

export async function POST(request: Request) {
  try {
    const user = await requireRole("driver");
    const input = Input.parse(await request.json());
    const prefix = `${user.id}/driver-onboarding/id/`;
    if (!input.path.startsWith(prefix)) throw new HttpError(400, "That upload does not belong to this driver.");
    const admin = supabaseAdmin();
    const { data: driver, error: driverError } = await admin.from("driver_profiles")
      .select("manually_onboarded").eq("user_id", user.id).single();
    if (driverError) throw driverError;
    if (!driver.manually_onboarded) throw new HttpError(403, "This account does not use manual driver onboarding.");
    const { data: existing, error: existingError } = await admin.from("driver_onboarding_documents")
      .select("id_doc_path").eq("driver_id", user.id).maybeSingle();
    if (existingError) throw existingError;
    const { data: file, error: downloadError } = await admin.storage.from("vendor-private").download(input.path);
    if (downloadError) throw downloadError;
    if (!file) throw new HttpError(400, "The uploaded file could not be found.");
    const buffer = Buffer.from(await file.arrayBuffer());
    validateVendorPrivateDocument("id_document", buffer, file.type);
    const { error: saveError } = await admin.from("driver_onboarding_documents").upsert({
      driver_id: user.id,
      id_doc_path: input.path,
    }, { onConflict: "driver_id" });
    if (saveError) {
      const { error: cleanupError } = await admin.storage.from("vendor-private").remove([input.path]);
      if (cleanupError) console.error("Could not remove an unreferenced driver identity document.", cleanupError);
      throw saveError;
    }
    const { error: auditError } = await admin.from("manual_driver_audit").insert({
      driver_id: user.id,
      actor_id: user.id,
      event: "id_document_uploaded",
    });
    if (auditError) throw auditError;
    if (existing?.id_doc_path && existing.id_doc_path !== input.path) {
      const { error: removeError } = await admin.storage.from("vendor-private").remove([existing.id_doc_path]);
      if (removeError) console.error("Could not remove a replaced driver identity document.", removeError);
    }
    return Response.json({ uploaded: true });
  } catch (error) { return toResponse(error); }
}
