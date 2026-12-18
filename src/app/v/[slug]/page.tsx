import { notFound } from "next/navigation";
import { demoVendorsEnabled, hasSupabaseEnv } from "@/lib/env";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { StorefrontExperience } from "@/components/customer/storefront-experience";
import { catalogImageUrl } from "@/lib/catalog-images";
import { getActiveVendorPromotions, promotionValueLabel } from "@/lib/vendor-promotions";
import { getActiveDiscountCodePromotions } from "@/lib/discount-codes";
import { getReviewStats } from "@/lib/reviews";
import { vendorOrderLoad } from "@/lib/vendor-order-load";
import { getSettings } from "@/lib/settings";
import { minimumLegFeeCents, type Band } from "@/lib/fees";
import { effectiveMinimumOrderCents } from "@/lib/minimum-order";
import type { MenuProduct } from "@/components/customer/product-list";

export const revalidate = 30;

export default async function Storefront({ params }: { params: Promise<{ slug: string }> }) {
  if (!hasSupabaseEnv()) return <div className="customer-app"><main className="cm-page"><section className="cm-empty-state"><h1>Set up Fetcha first</h1><p>Add your Supabase project keys to load vendor storefronts.</p></section></main></div>;
  const { slug } = await params;
  const admin = supabaseAdmin();
  let vendorQuery = admin.from("vendors")
    .select("id,slug,business_name,description,public_area_label,logo_path,cover_path,is_demo,is_checked_in,compliance_documents_due_at,accepts_delivery,accepts_collection,default_prep_minutes,minimum_order_cents,category_id,auto_accept_volume_limit,max_active_orders,orders_paused,categories!vendors_category_id_fkey(name),products(id,name,description,menu_category,price_cents,is_available,track_stock,stock_count,ready_now,prep_minutes,available_for_delivery,available_for_collection,deleted_at,product_images(path,sort_order))")
    .eq("slug", slug).in("status", ["active", "proxy_approved"]).eq("is_store_active", true);
  if (!demoVendorsEnabled()) vendorQuery = admin.from("vendors")
    .select("id,slug,business_name,description,public_area_label,logo_path,cover_path,is_demo,is_checked_in,compliance_documents_due_at,accepts_delivery,accepts_collection,default_prep_minutes,minimum_order_cents,category_id,auto_accept_volume_limit,max_active_orders,orders_paused,categories!vendors_category_id_fkey(name),products(id,name,description,menu_category,price_cents,is_available,track_stock,stock_count,ready_now,prep_minutes,available_for_delivery,available_for_collection,deleted_at,product_images(path,sort_order))")
    .eq("slug", slug).in("status", ["active", "proxy_approved"]).eq("is_store_active", true).eq("is_demo", false);
  const { data: vendor, error } = await vendorQuery.maybeSingle();
  if (error) throw error;
  if (!vendor || (vendor.compliance_documents_due_at && Date.parse(vendor.compliance_documents_due_at) <= Date.now())) notFound();
  const [{ data: isOpen, error: openError }, { data: activeOrders, error: activeOrdersError }, reviewStats, platformSettings, { data: categories, error: categoryError }] = await Promise.all([
    admin.rpc("vendor_is_open_now", { p_vendor: vendor.id }),
    admin.from("orders").select("id").eq("vendor_id", vendor.id).in("status", ["pending_payment", "awaiting_vendor", "preparing"]),
    getReviewStats(admin, "shop", vendor.id),
    getSettings(),
    admin.from("categories").select("id,slug,name,parent_id"),
  ]);
  if (openError) throw openError;
  if (activeOrdersError) throw activeOrdersError;
  if (categoryError) throw categoryError;
  const orderLoad = vendorOrderLoad(activeOrders?.length ?? 0, vendor.auto_accept_volume_limit, vendor.max_active_orders);
  const [promotions, discountCodes] = await Promise.all([
    getActiveVendorPromotions([vendor.id]),
    getActiveDiscountCodePromotions([vendor.id]),
  ]);
  const promotionByProduct = new Map<string, string>();
  for (const promotion of promotions) {
    for (const productId of promotion.productIds) {
      if (!promotionByProduct.has(productId)) promotionByProduct.set(productId, promotion.name);
    }
  }
  for (const discount of discountCodes) {
    for (const productId of discount.productIds) {
      promotionByProduct.set(productId, discount.label);
    }
  }
  const visibleProducts = (vendor.products ?? []).filter((product) => !product.deleted_at);
  const productIds = visibleProducts.map((product) => product.id);
  const popularity = new Map<string, number>();
  if (productIds.length) {
    const { data: popularProducts, error: popularityError } = await admin.rpc("market_popular_products", { p_product_ids: productIds });
    if (popularityError) {
      console.error("Could not load shop menu popularity.", popularityError);
    } else {
      for (const product of popularProducts ?? []) popularity.set(product.product_id, Number(product.order_count));
    }
  }
  const products: MenuProduct[] = visibleProducts.map((product) => ({
    ...product,
    prep_minutes: product.ready_now ? 0 : product.prep_minutes ?? vendor.default_prep_minutes,
    available_for_delivery: vendor.accepts_delivery && product.available_for_delivery,
    available_for_collection: vendor.accepts_collection && product.available_for_collection,
    promotionLabel: promotionByProduct.get(product.id) ?? null,
    order_count: popularity.get(product.id) ?? 0,
    image: catalogImageUrl(
      product.product_images?.slice().sort((a, b) => a.sort_order - b.sort_order)[0]?.path ?? null,
      (path) => admin.storage.from("product-images").getPublicUrl(path).data.publicUrl,
    ),
  }));
  const logo = catalogImageUrl(vendor.logo_path, (path) => admin.storage.from("vendor-media").getPublicUrl(path).data.publicUrl);
  const cover = catalogImageUrl(vendor.cover_path, (path) => admin.storage.from("vendor-media").getPublicUrl(path).data.publicUrl);
  return (
    <StorefrontExperience
      vendor={{
        id: vendor.id,
        slug: vendor.slug,
        name: vendor.business_name,
        description: vendor.description,
        area: vendor.public_area_label,
        logo,
        cover,
        category: vendor.categories?.[0]?.name ?? null,
        categoryId: vendor.category_id,
        isOpen: Boolean(isOpen),
        isCheckedIn: vendor.is_checked_in,
        prepMinutes: vendor.default_prep_minutes,
        minimumOrderCents: effectiveMinimumOrderCents(vendor.minimum_order_cents, vendor.category_id, categories ?? []),
        minimumDeliveryFeeCents: minimumLegFeeCents(Array.isArray(platformSettings.delivery_bands) ? platformSettings.delivery_bands as Band[] : []),
        acceptsDelivery: vendor.accepts_delivery,
        acceptsCollection: vendor.accepts_collection,
        isDemo: vendor.is_demo,
        ordersPaused: vendor.orders_paused,
        highVolume: orderLoad.highVolume,
        capacityReached: orderLoad.capacityReached,
      }}
      products={products}
      categories={(categories ?? []).map((category) => ({ id: category.id, slug: category.slug, name: category.name, parent_id: category.parent_id }))}
      reviewStats={reviewStats}
      promotions={[
        ...promotions.map((promotion) => ({
        id: promotion.id,
        name: promotion.name,
        label: promotionValueLabel(promotion),
        })),
        ...discountCodes.map((discount) => ({
          id: discount.id,
          name: discount.name,
          label: `Use ${discount.label} at checkout`,
        })),
      ]}
    />
  );
}
