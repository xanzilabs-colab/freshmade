import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { requirePlatformManagedVendor, replaceManagedMenuItemImage } from "@/lib/platform-managed-menu";
import { supabaseAdmin } from "@/lib/supabase/admin";

const ids = z.object({ vendorId: z.string().uuid(), productId: z.string().uuid() });
const imageTypes: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export async function POST(request: Request, context: { params: Promise<{ id: string; productId: string }> }) {
  try {
    await requireRole("admin");
    const params = await context.params;
    const { vendorId, productId } = ids.parse({ vendorId: params.id, productId: params.productId });
    const admin = supabaseAdmin();
    await requirePlatformManagedVendor(admin, vendorId);
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new HttpError(400, "Choose an image file.");
    const extension = imageTypes[file.type];
    if (!extension) throw new HttpError(400, "Use a JPEG, PNG, or WebP image.");
    if (file.size < 1 || file.size > 5 * 1024 * 1024) throw new HttpError(400, "Images must be 5 MB or smaller.");

    const path = `${vendorId}/${productId}/${randomUUID()}.${extension}`;
    const { error: uploadError } = await admin.storage.from("product-images").upload(path, await file.arrayBuffer(), {
      contentType: file.type,
      upsert: false,
    });
    if (uploadError) throw uploadError;
    let warning: string | null;
    try {
      warning = await replaceManagedMenuItemImage(admin, vendorId, productId, path);
    } catch (error) {
      const { error: cleanupError } = await admin.storage.from("product-images").remove([path]);
      if (cleanupError) throw new Error(`Could not save the image (${error instanceof Error ? error.message : "unknown error"}); uploaded-file cleanup also failed: ${cleanupError.message}`);
      throw error;
    }
    return Response.json({
      imageUrl: admin.storage.from("product-images").getPublicUrl(path).data.publicUrl,
      ...(warning ? { warning } : {}),
    });
  } catch (error) { return toResponse(error); }
}
