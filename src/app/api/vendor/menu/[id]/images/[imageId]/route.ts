import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

export async function DELETE(_request: Request, context: { params: Promise<{ id: string; imageId: string }> }) {
  try {
    const { vendor } = await requireVendor();
    const { id, imageId } = await context.params;
    const productId = z.string().uuid().parse(id);
    const imageUuid = z.string().uuid().parse(imageId);
    const admin = supabaseAdmin();
    const { data: product, error: productError } = await admin.from("products").select("id")
      .eq("id", productId).eq("vendor_id", vendor.id).is("deleted_at", null).maybeSingle();
    if (productError) throw productError;
    if (!product) throw new HttpError(404, "Menu item not found.");
    const { data: image, error: imageError } = await admin.from("product_images").select("id,path")
      .eq("id", imageUuid).eq("product_id", productId).maybeSingle();
    if (imageError) throw imageError;
    if (!image) throw new HttpError(404, "Image not found.");
    const { error: deleteError } = await admin.from("product_images").delete().eq("id", imageUuid);
    if (deleteError) throw deleteError;
    if (!image.path.startsWith("/demo/") && !/^https:\/\//i.test(image.path)) {
      const { error: storageError } = await admin.storage.from("product-images").remove([image.path]);
      if (storageError) throw storageError;
    }
    return Response.json({ deleted: true });
  } catch (error) { return toResponse(error); }
}
