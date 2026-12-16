import { notFound } from "next/navigation";
import { demoVendorsEnabled, hasSupabaseEnv } from "@/lib/env";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { CustomerItemDetail } from "@/components/customer/customer-item-detail";
import { catalogImageUrl } from "@/lib/catalog-images";
import { CustomerHeader, CustomerPageBack } from "@/components/customer/customer-header";
import { getActiveVendorPromotions } from "@/lib/vendor-promotions";

export const revalidate = 30;

export default async function ItemPage({ params }: { params: Promise<{ slug: string; id: string }> }) {
  if (!hasSupabaseEnv()) return <div className="customer-app"><CustomerHeader /><main className="cm-page"><CustomerPageBack href="/order" label="Fetcha" /><section className="cm-empty-state"><p>Set up Supabase to load this item.</p></section></main></div>;
  const { slug, id } = await params;
  const admin = supabaseAdmin();
  let vendorQuery = admin.from("vendors").select("id,slug,business_name,status,is_demo,compliance_documents_due_at").eq("slug", slug).in("status", ["active", "proxy_approved"]).eq("is_store_active", true);
  if (!demoVendorsEnabled()) vendorQuery = vendorQuery.eq("is_demo", false);
  const { data: vendor, error: vendorError } = await vendorQuery.maybeSingle();
  if (vendorError) throw vendorError;
  if (!vendor || (vendor.compliance_documents_due_at && Date.parse(vendor.compliance_documents_due_at) <= Date.now())) notFound();
  const { data: product, error: productError } = await admin.from("products")
    .select("id,name,description,menu_category,price_cents,is_available,track_stock,stock_count,ready_now,deleted_at,product_images(path,sort_order)")
    .eq("id", id).eq("vendor_id", vendor.id).is("deleted_at", null).maybeSingle();
  if (productError) throw productError;
  if (!product) notFound();
  const { data: isOpen, error: openError } = await admin.rpc("vendor_is_open_now", { p_vendor: vendor.id });
  if (openError) throw openError;
  const images = (product.product_images ?? [])
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((image) => catalogImageUrl(image.path, (path) => admin.storage.from("product-images").getPublicUrl(path).data.publicUrl))
    .filter((image): image is string => image !== null);
  const promotions = await getActiveVendorPromotions([vendor.id]);
  const promotionLabel = promotions.find((promotion) => promotion.productIds.includes(product.id))?.name ?? null;
  return <div className="customer-app cm-item-page">
    <CustomerHeader />
    <main className="cm-page"><CustomerPageBack href={`/v/${vendor.slug}`} label={vendor.business_name} /><CustomerItemDetail vendor={{ id: vendor.id, slug: vendor.slug, business_name: vendor.business_name }} product={{ ...product, images, promotionLabel }} isOpen={Boolean(isOpen)} /></main>
  </div>;
}
