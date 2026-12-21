import { supabaseBrowser } from "@/lib/supabase/browser";

export async function uploadParcelImage(file: File, uploadUrl: string) {
  let uploadFile: File = file;
  try {
    const bitmap = await createImageBitmap(file);
    const maxDimension = 1600;
    const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This browser could not prepare the photo.");
    context.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((result) => result ? resolve(result) : reject(new Error("Could not prepare the photo.")), "image/webp", 0.82);
    });
    uploadFile = new File([blob], "parcel.webp", { type: "image/webp" });
  } catch {
    if (file.size > 5 * 1024 * 1024) throw new Error("This photo is too large. Choose a smaller JPEG, PNG or WebP.");
    uploadFile = file;
  }

  const response = await fetch(uploadUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fileName: uploadFile.name, sizeBytes: uploadFile.size }),
  });
  const body = await response.json() as { path?: string; token?: string; mime?: string; error?: string };
  if (!response.ok || !body.path || !body.token || !body.mime) {
    throw new Error(body.error ?? "Could not prepare a parcel photo upload.");
  }
  const { error } = await supabaseBrowser().storage.from("parcel-images")
    .uploadToSignedUrl(body.path, body.token, uploadFile, { contentType: body.mime, cacheControl: "3600" });
  if (error) throw new Error(`Image upload failed: ${error.message}`);
  return body.path;
}
