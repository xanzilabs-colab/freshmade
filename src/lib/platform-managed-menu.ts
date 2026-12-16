import { HttpError } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

type AdminClient = ReturnType<typeof supabaseAdmin>;

export async function requirePlatformManagedVendor(admin: AdminClient, vendorId: string) {
  const { data: vendor, error } = await admin.from("vendors")
    .select("id,business_name,platform_managed").eq("id", vendorId).maybeSingle();
  if (error) throw error;
  if (!vendor) throw new HttpError(404, "Shop not found.");
  if (!vendor.platform_managed) throw new HttpError(409, "This shop is not marked as platform managed.");
  return vendor;
}

export async function replaceManagedMenuItemImage(
  admin: AdminClient,
  vendorId: string,
  productId: string,
  path: string | null,
): Promise<string | null> {
  const { data: product, error: productError } = await admin.from("products").select("id")
    .eq("id", productId).eq("vendor_id", vendorId).is("deleted_at", null).maybeSingle();
  if (productError) throw productError;
  if (!product) throw new HttpError(404, "Menu item not found.");

  const { data: existing, error: imagesError } = await admin.from("product_images")
    .select("id,path").eq("product_id", productId).order("sort_order", { ascending: true });
  if (imagesError) throw imagesError;
  if (path === null) {
    if (existing?.length) {
      const { error } = await admin.from("product_images").delete().eq("product_id", productId);
      if (error) throw error;
    }
  } else if (existing?.length) {
    const extraIds = existing.slice(1).map((image) => image.id);
    if (extraIds.length) {
      const { error: deleteError } = await admin.from("product_images").delete().in("id", extraIds);
      if (deleteError) throw deleteError;
    }
    const { error } = await admin.from("product_images").update({ path, sort_order: 0 }).eq("id", existing[0].id);
    if (error) throw error;
  } else {
    const { error } = await admin.from("product_images").insert({ product_id: productId, path, sort_order: 0 });
    if (error) throw error;
  }

  const oldStoragePaths = (existing ?? [])
    .map((image) => image.path as string)
    .filter((oldPath) => oldPath !== path && !/^https?:\/\//i.test(oldPath));
  if (!oldStoragePaths.length) return null;
  const { error: storageError } = await admin.storage.from("product-images").remove(oldStoragePaths);
  return storageError ? `The image was updated, but an old image file could not be removed: ${storageError.message}` : null;
}
