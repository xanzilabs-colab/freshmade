import { supabaseBrowser } from "@/lib/supabase/browser";

export async function uploadParcelImage(file: File, uploadUrl: string) {
  const response = await fetch(uploadUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fileName: file.name, sizeBytes: file.size }),
  });
  const body = await response.json() as { path?: string; token?: string; mime?: string; error?: string };
  if (!response.ok || !body.path || !body.token || !body.mime) {
    throw new Error(body.error ?? "Could not prepare a parcel photo upload.");
  }
  const { error } = await supabaseBrowser().storage.from("parcel-images")
    .uploadToSignedUrl(body.path, body.token, file, { contentType: body.mime });
  if (error) throw error;
  return body.path;
}
