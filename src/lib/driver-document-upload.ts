"use client";

import { supabaseBrowser } from "@/lib/supabase/browser";

async function uploadDriverOnboardingDocument(kind: "id_document" | "driver_license", file: File) {
  const signedResponse = await fetch("/api/driver/onboarding/documents", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind, mime: file.type, size: file.size }),
  });
  const signed = await signedResponse.json() as { path?: string; token?: string; error?: string };
  if (!signedResponse.ok || !signed.path || !signed.token) throw new Error(signed.error ?? "Could not prepare this upload.");

  const { error: uploadError } = await supabaseBrowser().storage.from("vendor-private")
    .uploadToSignedUrl(signed.path, signed.token, file, { contentType: file.type, upsert: false });
  if (uploadError) throw new Error(`File upload failed: ${uploadError.message}`);

  const completeResponse = await fetch("/api/driver/onboarding/documents/complete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind, path: signed.path }),
  });
  const complete = await completeResponse.json() as { error?: string };
  if (!completeResponse.ok) throw new Error(complete.error ?? "File uploaded but could not be attached to your driver profile.");
}

export function uploadDriverIdDocument(file: File) {
  return uploadDriverOnboardingDocument("id_document", file);
}

export function uploadDriverLicenseDocument(file: File) {
  return uploadDriverOnboardingDocument("driver_license", file);
}
