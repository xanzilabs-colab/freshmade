import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { demoVendorsEnabled, hasSupabaseEnv } from "@/lib/env";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { ProductList } from "@/components/customer/product-list";
import { catalogImageUrl } from "@/lib/catalog-images";
import { CustomerHeader, CustomerPageBack } from "@/components/customer/customer-header";
import { getActiveVendorPromotions } from "@/lib/vendor-promotions";
import { CategoryIcon } from "@/components/category-icon";
import { getReviewStats } from "@/lib/reviews";
import { vendorOrderLoad } from "@/lib/vendor-order-load";
import { HighVolumeNotice } from "@/components/customer/high-volume-notice";

export const dynamic = "force-dynamic";

export default async function Storefront({ params }: { params: Promise<{ slug: string }> }) {
  if (!hasSupabaseEnv()) return <div className="customer-app"><CustomerHeader /><main className="cm-page"><CustomerPageBack href="/order" label="FreshMade" /><section className="cm-empty-state"><h1>Set up FreshMade first</h1><p>Add your Supabase project keys to load vendor storefronts.</p></section></main></div>;
  const { slug } = await params;
  const admin = supabaseAdmin();
  let vendorQuery = admin.from("vendors")
    .select("id,slug,business_name,description,public_area_label,logo_path,cover_path,is_demo,compliance_documents_due_at,accepts_delivery,accepts_collection,default_prep_minutes,auto_accept_volume_limit,max_active_orders,orders_paused,categories(name),products(id,name,description,menu_category,price_cents,is_available,track_stock,stock_count,ready_now,prep_minutes,available_for_delivery,available_for_collection,deleted_at,product_images(path,sort_order))")
    .eq("slug", slug).in("status", ["active", "proxy_approved"]).single();
  if (!demoVendorsEnabled()) vendorQuery = admin.from("vendors")
    .select("id,slug,business_name,description,public_area_label,logo_path,cover_path,is_demo,compliance_documents_due_at,accepts_delivery,accepts_collection,default_prep_minutes,auto_accept_volume_limit,max_active_orders,orders_paused,categories(name),products(id,name,description,menu_category,price_cents,is_available,track_stock,stock_count,ready_now,prep_minutes,available_for_delivery,available_for_collection,deleted_at,product_images(path,sort_order))")
    .eq("slug", slug).in("status", ["active", "proxy_approved"]).eq("is_demo", false).single();
  const { data: vendor, error } = await vendorQuery;
  if (error || !vendor || (vendor.compliance_documents_due_at && Date.parse(vendor.compliance_documents_due_at) <= Date.now())) notFound();
  const [{ data: isOpen, error: openError }, { data: activeOrders, error: activeOrdersError }, reviewStats] = await Promise.all([
    admin.rpc("vendor_is_open_now", { p_vendor: vendor.id }),
    admin.from("orders").select("id").eq("vendor_id", vendor.id).in("status", ["pending_payment", "awaiting_vendor", "preparing"]),
    getReviewStats(admin, "shop", vendor.id),
  ]);
  if (openError) throw openError;
  if (activeOrdersError) throw activeOrdersError;
  const orderLoad = vendorOrderLoad(activeOrders?.length ?? 0, vendor.auto_accept_volume_limit, vendor.max_active_orders);
  const promotions = await getActiveVendorPromotions([vendor.id]);
  const promotionByProduct = new Map<string, string>();
  for (const promotion of promotions) {
    for (const productId of promotion.productIds) {
      if (!promotionByProduct.has(productId)) promotionByProduct.set(productId, promotion.name);
    }
  }
  const vendorPromotion = promotions[0]?.name ?? null;
  const products = (vendor.products ?? []).filter((product) => !product.deleted_at).map((product) => ({
    ...product,
    prep_minutes: product.ready_now ? 0 : product.prep_minutes ?? vendor.default_prep_minutes,
    available_for_delivery: vendor.accepts_delivery && product.available_for_delivery,
    available_for_collection: vendor.accepts_collection && product.available_for_collection,
    promotionLabel: promotionByProduct.get(product.id) ?? null,
    image: catalogImageUrl(
      product.product_images?.slice().sort((a, b) => a.sort_order - b.sort_order)[0]?.path ?? null,
      (path) => admin.storage.from("product-images").getPublicUrl(path).data.publicUrl,
    ),
  }));
  const logo = catalogImageUrl(vendor.logo_path, (path) => admin.storage.from("vendor-media").getPublicUrl(path).data.publicUrl);
  const cover = catalogImageUrl(vendor.cover_path, (path) => admin.storage.from("vendor-media").getPublicUrl(path).data.publicUrl);
  return (
    <div className="customer-app cm-store">
      <CustomerHeader />
      <main className="cm-page cm-store-page">
        {/* The image lives in its own clipped wrapper so the logo can overlap the cover edge without being cut off. */}
        <section className="cm-store-cover">
          <div className="cm-store-cover-media">
            {cover && <Image src={cover} alt="" fill sizes="100vw" unoptimized />}
            <div className="cm-store-cover-shade" />
          </div>
          {logo && <Image src={logo} alt="" width={72} height={72} unoptimized className="cm-store-logo" />}
          <Link className="cm-store-back" href="/order" aria-label="Back to shops">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>
          </Link>
        </section>
        <section className="cm-store-info">
          <div>
            <p className="cm-eyebrow"><CategoryIcon name={vendor.categories?.[0]?.name} className="mr-1 inline h-4 w-4 align-[-3px]" />{vendor.categories?.[0]?.name ?? "Local shop"}</p>
            <h1>{vendor.business_name}</h1>
            <p className="cm-store-description">{vendor.description || "Locally made, ready to order."}</p>
            <Link className="cm-store-rating" href={`/v/${vendor.slug}/reviews`}>
              <strong>★ {reviewStats.reviewCount ? reviewStats.averageRating.toFixed(1) : "New"}</strong>
              <span>{reviewStats.reviewCount} {reviewStats.reviewCount === 1 ? "review" : "reviews"}</span>
              <span aria-hidden>See all ›</span>
            </Link>
            <div className="cm-store-meta"><span>{vendor.public_area_label ?? "Lebowakgomo"}</span><span className={isOpen ? "is-open" : "is-closed"}>{isOpen ? "Open now" : "Closed now"}</span></div>
            {orderLoad.highVolume && <p className="cm-store-volume"><HighVolumeNotice detail /></p>}
            {vendor.orders_paused && <p className="cm-store-volume">This shop has temporarily paused new orders.</p>}
            {orderLoad.capacityReached && <p className="cm-store-volume">This shop has reached its current order limit and will accept orders again as capacity becomes available.</p>}
            {vendor.is_demo && <p className="cm-demo-note">Sample shop · sample menu and location</p>}
            {vendorPromotion && <p className="cm-store-promo">{vendorPromotion}</p>}
          </div>
          <div className="cm-store-stats">
            <div><b>{vendor.default_prep_minutes ? `${vendor.default_prep_minutes} min` : "Ready now"}</b><span>Prep time</span></div>
            <div><b>{[vendor.accepts_delivery && "Delivery", vendor.accepts_collection && "Collection"].filter(Boolean).join(" · ") || "Unavailable"}</b><span>Order types</span></div>
            <div><b>{products.length}</b><span>Menu items</span></div>
          </div>
        </section>
        <ProductList products={products} isOpen={Boolean(isOpen)} highVolume={orderLoad.highVolume} />
      </main>
    </div>
  );
}
