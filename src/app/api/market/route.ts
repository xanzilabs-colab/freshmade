import { demoVendorsEnabled, hasSupabaseEnv } from "@/lib/env";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { catalogImageUrl } from "@/lib/catalog-images";
import { getActiveVendorPromotions, promotionValueLabel } from "@/lib/vendor-promotions";
import { oneRelation } from "@/lib/supabase/relations";

export const dynamic = "force-dynamic";

function missingParentColumn(error: { code?: string; message?: string; details?: string }) {
  const message = `${error.message ?? ""} ${error.details ?? ""}`.toLowerCase();
  return error.code === "42703" || (message.includes("parent_id") && (message.includes("column") || message.includes("schema cache")));
}

export async function GET() {
  if (!hasSupabaseEnv()) return Response.json({ vendors: [] }, { headers: { "Cache-Control": "public, max-age=60, stale-while-revalidate=120" } });
  const admin = supabaseAdmin();
  const demoEnabled = demoVendorsEnabled();
  let { data: categories, error: categoryError } = await admin.from("categories")
    .select("id,slug,name,emoji,parent_id").eq("is_active", true).order("sort_order");
  if (categoryError && missingParentColumn(categoryError)) {
    const legacyCategories = await admin.from("categories").select("id,slug,name,emoji")
      .eq("is_active", true).order("sort_order");
    categories = legacyCategories.data?.map((category) => ({ ...category, parent_id: null })) ?? null;
    categoryError = legacyCategories.error;
  }
  if (categoryError) return Response.json({ error: "Could not load food categories." }, { status: 500 });
  let query = admin.from("vendors")
    .select("id,slug,business_name,description,public_area_label,logo_path,cover_path,is_demo,compliance_documents_due_at,category_id,categories(id,name,emoji),products(id,name,description,price_cents,is_available,deleted_at,product_images(path,sort_order))")
    .eq("status", "active")
    .is("products.deleted_at", null)
    .order("sort_order", { referencedTable: "products", ascending: true })
    .order("business_name");
  if (!demoEnabled) query = query.eq("is_demo", false);
  const { data, error } = await query;
  if (error) return Response.json({ error: "Could not load vendors." }, { status: 500 });
  const now = Date.now();
  let visibleRows = (data ?? []).filter((vendor) => !vendor.compliance_documents_due_at || Date.parse(vendor.compliance_documents_due_at) > now);
  const statuses = await Promise.all(visibleRows.map((vendor) => admin.rpc("vendor_is_open_now", { p_vendor: vendor.id })));
  if (statuses.some((status) => status.error)) return Response.json({ error: "Could not load vendor availability." }, { status: 500 });
  visibleRows = visibleRows.map((vendor, index) => ({ ...vendor, is_open: statuses[index].data === true }));
  const productIds = visibleRows.flatMap((vendor) => (
    (vendor.products as { id: string; deleted_at: string | null }[] | null) ?? []
  ).filter((product) => !product.deleted_at).map((product) => product.id));
  const popularity = new Map<string, number>();
  let popularItemsAvailable = true;
  if (productIds.length) {
    const { data: popularProducts, error: popularityError } = await admin.rpc("market_popular_products", { p_product_ids: productIds });
    if (popularityError) {
      popularItemsAvailable = false;
      console.error("Could not load marketplace popularity; continuing with the menu.", popularityError);
    } else {
      for (const product of popularProducts ?? []) popularity.set(product.product_id, Number(product.order_count));
    }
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
      logo: catalogImageUrl(logoPath, (path) => admin.storage.from("vendor-media").getPublicUrl(path).data.publicUrl),
      cover: catalogImageUrl(coverPath, (path) => admin.storage.from("vendor-media").getPublicUrl(path).data.publicUrl),
      category: (() => {
        const category = oneRelation(vendor.categories);
        return category ? { ...category, parent_id: categories?.find((row) => row.id === vendor.category_id)?.parent_id ?? null } : null;
      })(),
      promotionLabel: promotion?.name ?? null,
      products: ((vendor.products as { id: string; name: string; description: string | null; price_cents: number; is_available: boolean; deleted_at: string | null; product_images?: { path: string; sort_order: number }[] }[] | null) ?? []).filter((product) => !product.deleted_at).map((product) => ({
        id: product.id,
        name: product.name,
        description: product.description,
        price_cents: product.price_cents,
        is_available: product.is_available,
        order_count: popularity.get(product.id) ?? 0,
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
  const vendorsWithMenuItems = new Set(visibleRows
    .filter((vendor) => Array.isArray(vendor.products) && vendor.products.some((product) => !product.deleted_at))
    .map((vendor) => vendor.category_id));
  const categoriesWithItems = (categories ?? []).filter((category) => category.parent_id === null && (
    vendorsWithMenuItems.has(category.id)
    || (categories ?? []).some((child) => child.parent_id === category.id && vendorsWithMenuItems.has(child.id))
  ));
  return Response.json({ vendors, categories: categoriesWithItems, promotions: marketPromotions, popularItemsAvailable }, {
    headers: { "Cache-Control": "public, max-age=60, stale-while-revalidate=120" },
  });
}
