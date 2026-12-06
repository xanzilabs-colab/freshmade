import Link from "next/link";
import { notFound } from "next/navigation";
import { demoVendorsEnabled, hasSupabaseEnv } from "@/lib/env";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { CustomerItemDetail } from "@/components/customer/customer-item-detail";
import { catalogImageUrl } from "@/lib/catalog-images";

export const dynamic = "force-dynamic";

export default async function ItemPage({ params }: { params: Promise<{ slug: string; id: string }> }) {
  if (!hasSupabaseEnv()) return <main className="mx-auto max-w-xl p-6"><Link href="/">← Freshamade</Link><p className="mt-8">Set up Supabase to load this item.</p></main>;
  const { slug, id } = await params;
  const admin = supabaseAdmin();
  let vendorQuery = admin.from("vendors").select("id,slug,business_name,status,is_demo,compliance_documents_due_at").eq("slug", slug).eq("status", "active");
  if (!demoVendorsEnabled()) vendorQuery = vendorQuery.eq("is_demo", false);
  const { data: vendor, error: vendorError } = await vendorQuery.single();
  if (vendorError || !vendor || (vendor.compliance_documents_due_at && Date.parse(vendor.compliance_documents_due_at) <= Date.now())) notFound();
  const { data: product, error: productError } = await admin.from("products")
    .select("id,name,description,menu_category,price_cents,is_available,track_stock,stock_count,ready_now,deleted_at,product_images(path,sort_order)")
    .eq("id", id).eq("vendor_id", vendor.id).is("deleted_at", null).single();
  if (productError || !product) notFound();
  const { data: isOpen, error: openError } = await admin.rpc("vendor_is_open_now", { p_vendor: vendor.id });
  if (openError) throw openError;
  const images = (product.product_images ?? [])
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((image) => catalogImageUrl(image.path, (path) => admin.storage.from("product-images").getPublicUrl(path).data.publicUrl))
    .filter((image): image is string => image !== null);
  return <main className="mx-auto min-h-screen max-w-[480px] px-4 pb-40">
    <header className="flex h-14 items-center border-b border-[var(--line)]"><Link className="font-bold text-[var(--primary-700)]" href={`/v/${vendor.slug}`}>← {vendor.business_name}</Link></header>
    <CustomerItemDetail vendor={{ id: vendor.id, slug: vendor.slug, business_name: vendor.business_name }} product={{ ...product, images }} isOpen={Boolean(isOpen)} />
  </main>;
}
