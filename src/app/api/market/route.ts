import { demoVendorsEnabled, hasSupabaseEnv } from "@/lib/env";
import { parseCoordinates } from "@/lib/geo";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { catalogImageUrl } from "@/lib/catalog-images";
import { getActiveVendorPromotions, promotionValueLabel } from "@/lib/vendor-promotions";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!hasSupabaseEnv()) return Response.json({ vendors: [] });
  const url = new URL(request.url);
  const location = parseCoordinates(url.searchParams.get("lat"), url.searchParams.get("lng"));
  const admin = supabaseAdmin();
  const demoEnabled = demoVendorsEnabled();
  const { data: categories, error: categoryError } = await admin.from("categories")
    .select("slug,name,emoji").eq("is_active", true).order("sort_order");
  if (categoryError) return Response.json({ error: "Could not load food categories." }, { status: 500 });
  let ids: string[] | null = null;
  if (location) {
    const { data, error } = await admin.rpc("nearby_vendors", { p_lat: location.lat, p_lng: location.lng, p_radius_m: 6000 });
    if (error) return Response.json({ error: "Could not load nearby vendors." }, { status: 500 });
    const nearbyIds = (data ?? []).filter((vendor: { is_open: boolean }) => vendor.is_open).map((vendor: { vendor_id: string }) => vendor.vendor_id);
    if (!nearbyIds.length) return Response.json({ vendors: [], categories: categories ?? [] });
    ids = nearbyIds;
  }
  let query = admin.from("vendors")
    .select("id,slug,business_name,description,public_area_label,logo_path,cover_path,is_demo,compliance_documents_due_at,categories(name,emoji),products!inner(id,name,price_cents,product_images(path,sort_order))")
    .eq("status", "active")
    .eq("is_checked_in", true)
    .eq("products.is_available", true)
    .is("products.deleted_at", null)
    .order("sort_order", { referencedTable: "products", ascending: true })
    .limit(3, { referencedTable: "products" })
    .order("business_name");
  if (!demoEnabled) query = query.eq("is_demo", false);
  if (ids) query = query.in("id", ids);
  const { data, error } = await query;
  if (error) return Response.json({ error: "Could not load vendors." }, { status: 500 });
  const now = Date.now();
  let visibleRows = (data ?? []).filter((vendor) => !vendor.compliance_documents_due_at || Date.parse(vendor.compliance_documents_due_at) > now);
  if (!ids) {
    const statuses = await Promise.all(visibleRows.map((vendor) => admin.rpc("vendor_is_open_now", { p_vendor: vendor.id })));
    if (statuses.some((status) => status.error)) return Response.json({ error: "Could not load vendor availability." }, { status: 500 });
    visibleRows = visibleRows.filter((_vendor, index) => {
      return statuses[index].data === true;
    });
  }
  let promotions;
  try {
    promotions = await getActiveVendorPromotions(visibleRows.map((vendor) => vendor.id));
  } catch (error) {
    console.error("Could not load active marketplace promotions.", error);
    return Response.json({ error: "Could not load local offers." }, { status: 500 });
  }
  const promotionByProduct = new Map<string, string>();
  const promotionByVendor = new Map<string, (typeof promotions)[number]>();
  for (const promotion of promotions) {
    if (!promotionByVendor.has(promotion.vendorId)) promotionByVendor.set(promotion.vendorId, promotion);
    for (const productId of promotion.productIds) {
      if (!promotionByProduct.has(productId)) promotionByProduct.set(productId, promotion.name);
    }
  }
  const vendors = visibleRows.map((vendor) => {
    const logoPath = vendor.logo_path as string | null;
    const coverPath = vendor.cover_path as string | null;
    const promotion = promotionByVendor.get(vendor.id);
    return {
      ...vendor,
      logo: catalogImageUrl(logoPath, (path) => admin.storage.from("vendor-assets").getPublicUrl(path).data.publicUrl),
      cover: catalogImageUrl(coverPath, (path) => admin.storage.from("vendor-assets").getPublicUrl(path).data.publicUrl),
      category: vendor.categories,
      promotionLabel: promotion?.name ?? null,
      products: ((vendor.products as { id: string; name: string; price_cents: number; product_images?: { path: string; sort_order: number }[] }[] | null) ?? []).map((product) => ({
        id: product.id,
        name: product.name,
        price_cents: product.price_cents,
        image: catalogImageUrl(product.product_images?.sort((a, b) => a.sort_order - b.sort_order)[0]?.path ?? null, (path) => admin.storage.from("product-images").getPublicUrl(path).data.publicUrl),
        promotionLabel: promotionByProduct.get(product.id) ?? null,
      })),
    };
  });
  const marketPromotions = promotions.map((promotion) => {
    const vendor = vendors.find((row) => row.id === promotion.vendorId);
    if (!vendor) return null;
    const product = vendor.products.find((row) => promotion.productIds.includes(row.id));
    return {
      id: promotion.id,
      name: promotion.name,
      vendorName: vendor.business_name,
      vendorSlug: vendor.slug,
      valueLabel: promotionValueLabel(promotion),
      image: product?.image ?? vendor.cover,
    };
  }).filter((promotion) => promotion !== null);
  return Response.json({ vendors, categories: categories ?? [], promotions: marketPromotions });
}
