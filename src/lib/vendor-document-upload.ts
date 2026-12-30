"use client";

import { supabaseBrowser } from "@/lib/supabase/browser";

async function fetchUploadStep(input: RequestInfo | URL, init: RequestInit, failureMessage: string) {
  try {
    return await fetch(input, init);
  } catch (reason) {
    const detail = reason instanceof Error ? `: ${reason.message}` : "";
    throw new Error(`${failureMessage}${detail}`);
  }
}

export async function uploadVendorDocument(kind: "id_document" | "selfie" | "bank_proof", file: File) {
  const signedResponse = await fetchUploadStep("/api/vendor/settings/documents", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind, mime: file.type, size: file.size }),
  }, "Could not reach the server to prepare the document upload");
  const signed = await signedResponse.json() as { path?: string; token?: string; error?: string };
  if (!signedResponse.ok || !signed.path || !signed.token) throw new Error(signed.error ?? "Could not prepare this upload.");

  let uploadError: Error | null;
  try {
    ({ error: uploadError } = await supabaseBrowser().storage.from("vendor-private")
      .uploadToSignedUrl(signed.path, signed.token, file, { contentType: file.type, upsert: false }));
  } catch (reason) {
    const detail = reason instanceof Error ? `: ${reason.message}` : "";
    throw new Error(`Could not upload the file to secure storage${detail}`);
  }
  if (uploadError) throw new Error(`File upload failed: ${uploadError.message}`);

  const completeResponse = await fetchUploadStep("/api/vendor/settings/documents/complete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind, path: signed.path }),
  }, "The file uploaded, but the server could not attach it to your vendor profile");
  const complete = await completeResponse.json() as { error?: string };
  if (!completeResponse.ok) throw new Error(complete.error ?? "File uploaded but could not be attached to your vendor profile.");
}
