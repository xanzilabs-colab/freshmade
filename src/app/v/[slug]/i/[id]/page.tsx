import { notFound } from "next/navigation";
import { demoVendorsEnabled, hasSupabaseEnv } from "@/lib/env";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { CustomerItemDetail } from "@/components/customer/customer-item-detail";
import { CustomerHeader } from "@/components/customer/customer-header";

export const revalidate = 30;

export default async function ItemPage({ params }: { params: Promise<{ slug: string; id: string }> }) {
  if (!hasSupabaseEnv()) return <div className="customer-app"><CustomerHeader /><main className="cm-page"><section className="cm-empty-state"><p>Set up Supabase to load this item.</p></section></main></div>;
  const { slug, id } = await params;
  const admin = supabaseAdmin();
  let vendorQuery = admin.from("vendors").select("id,slug,business_name,status,is_demo,is_checked_in,compliance_documents_due_at").eq("slug", slug).in("status", ["active", "proxy_approved"]).eq("is_store_active", true);
  if (!demoVendorsEnabled()) vendorQuery = vendorQuery.eq("is_demo", false);
  const { data: vendor, error: vendorError } = await vendorQuery.maybeSingle();
  if (vendorError) throw vendorError;
  if (!vendor || (vendor.compliance_documents_due_at && Date.parse(vendor.compliance_documents_due_at) <= Date.now())) notFound();
  const { data: product, error: productError } = await admin.from("products")
    .select("id")
    .eq("id", id).eq("vendor_id", vendor.id).is("deleted_at", null).maybeSingle();
  if (productError) throw productError;
  if (!product) notFound();
  return <div className="customer-app cm-item-page">
    <CustomerHeader />
    <CustomerItemDetail productId={product.id} vendorSlug={vendor.slug} />
  </div>;
}
