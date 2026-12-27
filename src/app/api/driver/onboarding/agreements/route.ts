import { randomUUID } from "node:crypto";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { DRIVER_PRIVACY_VERSION, DRIVER_TERMS_VERSION } from "@/lib/driver-onboarding";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { validateVendorPrivateDocument } from "@/lib/vendor-private-documents";

export async function POST(request: Request) {
  try {
    const user = await requireRole("driver");
    const contentLength = Number(request.headers.get("content-length"));
    if (Number.isFinite(contentLength) && contentLength > 6 * 1024 * 1024) {
      throw new HttpError(413, "The selfie upload is too large.");
    }
    const form = await request.formData();
    if (form.get("agreedToTerms") !== "true" || form.get("agreedToPrivacy") !== "true") {
      throw new HttpError(400, "Accept the driver terms and privacy notice before continuing.");
    }
    if (form.get("selfieConsent") !== "true") throw new HttpError(400, "Consent to the selfie capture before continuing.");
    const selfie = form.get("selfie");
    if (!(selfie instanceof File) || selfie.size < 1 || selfie.size > 5 * 1024 * 1024) {
      throw new HttpError(400, "Capture a selfie smaller than 5 MB.");
    }
    const buffer = Buffer.from(await selfie.arrayBuffer());
    const extension = validateVendorPrivateDocument("selfie", buffer, selfie.type);
    const admin = supabaseAdmin();
    const { data: driver, error: driverError } = await admin.from("driver_profiles")
      .select("manually_onboarded").eq("user_id", user.id).single();
    if (driverError) throw driverError;
    if (!driver.manually_onboarded) throw new HttpError(403, "This account does not use manual driver onboarding.");

    const { data: previous, error: previousError } = await admin.from("driver_legal_acceptances")
      .select("selfie_path").eq("driver_id", user.id).eq("terms_version", DRIVER_TERMS_VERSION)
      .eq("privacy_version", DRIVER_PRIVACY_VERSION).maybeSingle();
    if (previousError) throw previousError;
    const path = `${user.id}/driver-onboarding/agreement-selfie/${randomUUID()}.${extension}`;
    const { error: uploadError } = await admin.storage.from("vendor-private").upload(path, buffer, {
      contentType: selfie.type,
      upsert: false,
    });
    if (uploadError) throw uploadError;
    const { error: saveError } = await admin.from("driver_legal_acceptances").upsert({
      driver_id: user.id,
      terms_version: DRIVER_TERMS_VERSION,
      privacy_version: DRIVER_PRIVACY_VERSION,
      accepted_at: new Date().toISOString(),
      selfie_captured_at: new Date().toISOString(),
      selfie_path: path,
    }, { onConflict: "driver_id,terms_version,privacy_version" });
    if (saveError) {
      const { error: cleanupError } = await admin.storage.from("vendor-private").remove([path]);
      if (cleanupError) console.error("Could not remove an unreferenced driver agreement selfie.", cleanupError);
      throw saveError;
    }
    const { error: auditError } = await admin.from("manual_driver_audit").insert({
      driver_id: user.id,
      actor_id: user.id,
      event: "driver_agreements_accepted",
      details: { termsVersion: DRIVER_TERMS_VERSION, privacyVersion: DRIVER_PRIVACY_VERSION },
    });
    if (auditError) throw auditError;
    if (previous?.selfie_path && previous.selfie_path !== path) {
      const { error: removeError } = await admin.storage.from("vendor-private").remove([previous.selfie_path]);
      if (removeError) console.error("Could not remove a replaced driver agreement selfie.", removeError);
    }
    return Response.json({ accepted: true });
  } catch (error) { return toResponse(error); }
}
