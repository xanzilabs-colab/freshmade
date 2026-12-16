import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { catalogImageUrl } from "@/lib/catalog-images";
import { requirePlatformManagedVendor, replaceManagedMenuItemImage } from "@/lib/platform-managed-menu";
import { supabaseAdmin } from "@/lib/supabase/admin";

const MenuItem = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(500).default(""),
  menuCategory: z.string().trim().min(1).max(40).default("Other"),
  priceCents: z.number().int().min(1).max(1_000_000),
  imageUrl: z.string().trim().url().max(1_000)
    .refine((value) => new URL(value).protocol === "https:", "Image URLs must use HTTPS.")
    .nullable().optional(),
});
const Input = z.discriminatedUnion("action", [
  MenuItem.extend({ action: z.literal("save"), productId: z.string().uuid().optional() }),
  z.object({ action: z.literal("import"), items: z.array(MenuItem).min(1).max(1_000) }),
]);
const ProductId = z.object({ productId: z.string().uuid() });

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    await requireRole("admin");
    const vendorId = z.string().uuid().parse((await context.params).id);
    const admin = supabaseAdmin();
    const vendor = await requirePlatformManagedVendor(admin, vendorId);
    const { data, error } = await admin.from("products")
      .select("id,name,description,menu_category,price_cents,is_available,product_images(path,sort_order)")
      .eq("vendor_id", vendorId).is("deleted_at", null).order("sort_order");
    if (error) throw error;
    return Response.json({
      vendor,
      products: (data ?? []).map((product) => {
        const image = [...(product.product_images ?? [])].sort((a, b) => a.sort_order - b.sort_order)[0];
        return {
          ...product,
          imageUrl: image ? catalogImageUrl(image.path, (path) => admin.storage.from("product-images").getPublicUrl(path).data.publicUrl) : null,
        };
      }),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return toResponse(error); }
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    await requireRole("admin");
    const vendorId = z.string().uuid().parse((await context.params).id);
    const admin = supabaseAdmin();
    await requirePlatformManagedVendor(admin, vendorId);
    const input = Input.parse(await request.json());
    if (input.action === "save") {
      const values = {
        name: input.name,
        description: input.description || null,
        menu_category: input.menuCategory,
        price_cents: input.priceCents,
      };
      const saved = input.productId
        ? await admin.from("products").update(values).eq("id", input.productId).eq("vendor_id", vendorId)
          .is("deleted_at", null).select("id").maybeSingle()
        : await admin.from("products").insert({
          vendor_id: vendorId,
          ...values,
          is_available: true,
          ready_now: false,
          available_for_delivery: true,
          available_for_collection: true,
        }).select("id").single();
      if (saved.error) throw saved.error;
      if (!saved.data) throw new HttpError(404, "Menu item not found.");
      let imageWarning: string | null = null;
      if (input.imageUrl !== undefined) {
        try {
          imageWarning = await replaceManagedMenuItemImage(admin, vendorId, saved.data.id, input.imageUrl);
        } catch (error) {
          if (!input.productId) {
            const { error: cleanupError } = await admin.from("products").delete().eq("id", saved.data.id);
            if (cleanupError) throw new Error(`Could not save the image (${error instanceof Error ? error.message : "unknown error"}); the new menu item could not be rolled back: ${cleanupError.message}`);
          }
          throw error;
        }
      }
      return Response.json({ productId: saved.data.id, ...(imageWarning ? { warning: imageWarning } : {}) }, { status: input.productId ? 200 : 201 });
    }

    const products = input.items.map((item) => ({
      id: randomUUID(),
      vendor_id: vendorId,
      name: item.name,
      description: item.description || null,
      menu_category: item.menuCategory,
      price_cents: item.priceCents,
      is_available: true,
      ready_now: false,
      available_for_delivery: true,
      available_for_collection: true,
    }));
    const { error: insertError } = await admin.from("products").insert(products);
    if (insertError) throw insertError;
    const images = input.items.flatMap((item, index) => item.imageUrl
      ? [{ product_id: products[index].id, path: item.imageUrl, sort_order: 0 }]
      : []);
    if (images.length) {
      const { error: imageError } = await admin.from("product_images").insert(images);
      if (imageError) {
        const { error: cleanupError } = await admin.from("products").delete().in("id", products.map((product) => product.id));
        if (cleanupError) throw new Error(`Image import failed and the new menu items could not be rolled back: ${cleanupError.message}`);
        throw imageError;
      }
    }
    return Response.json({ imported: products.length }, { status: 201 });
  } catch (error) { return toResponse(error); }
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    await requireRole("admin");
    const vendorId = z.string().uuid().parse((await context.params).id);
    const admin = supabaseAdmin();
    await requirePlatformManagedVendor(admin, vendorId);
    const { productId } = ProductId.parse(await request.json());
    const { data, error } = await admin.from("products").update({ deleted_at: new Date().toISOString(), is_available: false })
      .eq("id", productId).eq("vendor_id", vendorId).is("deleted_at", null).select("id").maybeSingle();
    if (error) throw error;
    if (!data) throw new HttpError(404, "Menu item not found.");
    return Response.json({ deleted: true });
  } catch (error) { return toResponse(error); }
}
