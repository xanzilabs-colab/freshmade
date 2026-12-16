import { requireCustomer } from "@/lib/auth";
import { toResponse } from "@/lib/errors";
import { catalogImageUrl } from "@/lib/catalog-images";
import { supabaseAdmin } from "@/lib/supabase/admin";

export async function GET() {
  try {
    const user = await requireCustomer();
    const admin = supabaseAdmin();
    const { data: favorites, error: favoritesError } = await admin.from("customer_favorite_products")
      .select("product_id,created_at")
      .eq("customer_id", user.id)
      .order("created_at", { ascending: false });
    if (favoritesError) throw favoritesError;
    const productIds = (favorites ?? []).map((favorite) => favorite.product_id);
    if (!productIds.length) return Response.json({ products: [] }, { headers: { "Cache-Control": "no-store" } });

    const { data: products, error: productsError } = await admin.from("products")
      .select("id,vendor_id,name,menu_category,price_cents,deleted_at,product_images(path,sort_order)")
      .in("id", productIds)
      .is("deleted_at", null);
    if (productsError) throw productsError;
    const vendorIds = [...new Set((products ?? []).map((product) => product.vendor_id))];
    if (!vendorIds.length) return Response.json({ products: [] }, { headers: { "Cache-Control": "no-store" } });
    const { data: vendors, error: vendorsError } = await admin.from("vendors")
      .select("id,slug,business_name,status,is_store_active")
      .in("id", vendorIds)
      .in("status", ["active", "proxy_approved"])
      .eq("is_store_active", true);
    if (vendorsError) throw vendorsError;
    const vendorsById = new Map((vendors ?? []).map((vendor) => [vendor.id, vendor]));
    const productsById = new Map((products ?? []).map((product) => [product.id, product]));
    const savedProducts = productIds.flatMap((id) => {
      const product = productsById.get(id);
      const vendor = product ? vendorsById.get(product.vendor_id) : undefined;
      if (!product || !vendor) return [];
      const imagePath = product.product_images?.slice().sort((a, b) => a.sort_order - b.sort_order)[0]?.path;
      const image = catalogImageUrl(
        imagePath,
        (path) => admin.storage.from("product-images").getPublicUrl(path).data.publicUrl,
      );
      return [{
        id: product.id,
        name: product.name,
        menuCategory: product.menu_category,
        priceCents: product.price_cents,
        image,
        vendorSlug: vendor.slug,
        vendorName: vendor.business_name,
      }];
    });
    return Response.json({ products: savedProducts }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}
