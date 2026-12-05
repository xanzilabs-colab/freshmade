import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const ImageRequest = z.object({ size: z.number().int().positive().max(5 * 1024 * 1024) });

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { vendor } = await requireVendor();
    const productId = z.string().uuid().parse((await context.params).id);
    const input = ImageRequest.parse(await request.json());
    const admin = supabaseAdmin();
    const { data: product, error: productError } = await admin.from("products").select("id")
      .eq("id", productId).eq("vendor_id", vendor.id).is("deleted_at", null).maybeSingle();
    if (productError) throw productError;
    if (!product) throw new HttpError(404, "Menu item not found.");
    const { count, error: countError } = await admin.from("product_images").select("id", { count: "exact", head: true }).eq("product_id", productId);
    if (countError) throw countError;
    if ((count ?? 0) >= 8) throw new HttpError(400, "A menu item can have up to eight photos.");

    const path = `${vendor.id}/${productId}/${randomUUID()}.webp`;
    const { data, error } = await admin.storage.from("product-images").createSignedUploadUrl(path);
    if (error) throw error;
    return Response.json({ path: data.path, token: data.token, size: input.size });
  } catch (error) { return toResponse(error); }
}
