import { randomUUID } from "node:crypto";
import { requireVendor } from "@/lib/auth";
import { catalogImageUrl } from "@/lib/catalog-images";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const bucket = "vendor-media";
async function mediaUrl(path: string | null) {
  return catalogImageUrl(path, (key) => supabaseAdmin().storage.from(bucket).getPublicUrl(key).data.publicUrl);
}

export async function GET() {
  try {
    const { vendor } = await requireVendor();
    return Response.json({
      logoUrl: await mediaUrl(vendor.logo_path),
      coverUrl: await mediaUrl(vendor.cover_path),
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return toResponse(error); }
}

export async function POST(request: Request) {
  try {
    const { vendor } = await requireVendor();
    const formData = await request.formData();
    const kind = formData.get("kind");
    const file = formData.get("file");
    if (kind !== "logo" && kind !== "cover") throw new HttpError(400, "Choose a logo or cover image.");
    if (!(file instanceof File)) throw new HttpError(400, "Choose an image to upload.");
    if (file.size < 1 || file.size > 5 * 1024 * 1024) throw new HttpError(400, "Images must be 5 MB or smaller.");
    const extension = file.type === "image/jpeg" ? "jpg"
      : file.type === "image/png" ? "png"
        : file.type === "image/webp" ? "webp" : null;
    if (!extension) throw new HttpError(400, "Use a JPEG, PNG or WebP image.");

    const admin = supabaseAdmin();
    const column = kind === "cover" ? "cover_path" : "logo_path";
    const previousPath = kind === "cover" ? vendor.cover_path : vendor.logo_path;
    const path = `${vendor.id}/${kind}-${randomUUID()}.${extension}`;
    const { error: uploadError } = await admin.storage.from(bucket).upload(path, Buffer.from(await file.arrayBuffer()), {
      contentType: file.type,
      upsert: false,
    });
    if (uploadError) throw uploadError;

    const update = kind === "cover" ? { cover_path: path } : { logo_path: path };
    const { error: updateError } = await admin.from("vendors").update(update).eq("id", vendor.id);
    if (updateError) {
      const { error: cleanupError } = await admin.storage.from(bucket).remove([path]);
      if (cleanupError) throw new Error(`Could not save the image, and its temporary upload could not be removed: ${cleanupError.message}`);
      throw updateError;
    }

    let warning: string | null = null;
    if (previousPath?.startsWith(`${vendor.id}/`)) {
      const { error: removeError } = await admin.storage.from(bucket).remove([previousPath]);
      if (removeError) warning = "Image saved, but the previous image could not be removed.";
    }
    const imageUrl = await mediaUrl(path);
    return Response.json({
      saved: true,
      logoUrl: kind === "logo" ? imageUrl : await mediaUrl(vendor.logo_path),
      coverUrl: kind === "cover" ? imageUrl : await mediaUrl(vendor.cover_path),
      warning,
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return toResponse(error); }
}
