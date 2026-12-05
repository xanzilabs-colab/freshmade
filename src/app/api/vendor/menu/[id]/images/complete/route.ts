import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Complete = z.object({ path: z.string().min(1).max(300) });

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { vendor } = await requireVendor();
    const productId = z.string().uuid().parse((await context.params).id);
    const { path } = Complete.parse(await request.json());
    const prefix = `${vendor.id}/${productId}/`;
    if (!path.startsWith(prefix) || !path.endsWith(".webp")) throw new HttpError(400, "Invalid image path.");
    const admin = supabaseAdmin();
    const { data: product, error: productError } = await admin.from("products").select("id")
      .eq("id", productId).eq("vendor_id", vendor.id).is("deleted_at", null).maybeSingle();
    if (productError) throw productError;
    if (!product) throw new HttpError(404, "Menu item not found.");
    const fileName = path.slice(prefix.length);
    const { data: files, error: listError } = await admin.storage.from("product-images").list(prefix, { search: fileName });
    if (listError) throw listError;
    if (!files?.some((file) => file.name === fileName)) throw new HttpError(400, "The image upload was not found.");
    const { count, error: countError } = await admin.from("product_images").select("id", { count: "exact", head: true }).eq("product_id", productId);
    if (countError) throw countError;
    const { data, error } = await admin.from("product_images").insert({
      product_id: productId,
      path,
      sort_order: count ?? 0,
    }).select("id,path,sort_order").single();
    if (error) throw error;
    return Response.json({ image: { ...data, url: admin.storage.from("product-images").getPublicUrl(path).data.publicUrl } }, { status: 201 });
  } catch (error) { return toResponse(error); }
}
