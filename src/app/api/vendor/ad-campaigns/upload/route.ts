import { randomUUID } from "node:crypto";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { vendorCanManageAdCampaigns } from "@/lib/vendor-menu-access";

const types: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export async function POST(request: Request) {
  try {
    const { vendor } = await requireVendor();
    const admin = supabaseAdmin();
    if (!await vendorCanManageAdCampaigns(admin, vendor.id, vendor.category_id)) {
      throw new HttpError(403, "Ad campaigns are only available to vendors with a manual menu. Use Shop visibility instead.");
    }
    const form = await request.formData();
    const file = form.get("image");
    if (!(file instanceof File) || file.size < 1 || file.size > 5 * 1024 * 1024) {
      throw new HttpError(400, "Choose an image smaller than 5 MB.");
    }
    const extension = types[file.type];
    if (!extension) throw new HttpError(400, "Use a JPEG, PNG or WebP image.");
    const path = `${vendor.id}/${randomUUID()}.${extension}`;
    const buffer = Buffer.from(await file.arrayBuffer());
    const { error } = await admin.storage.from("ad-campaign-images").upload(path, buffer, {
      contentType: file.type,
      upsert: false,
    });
    if (error) throw error;
    const url = admin.storage.from("ad-campaign-images").getPublicUrl(path).data.publicUrl;
    return Response.json({ imageUrl: url });
  } catch (error) {
    return toResponse(error);
  }
}
