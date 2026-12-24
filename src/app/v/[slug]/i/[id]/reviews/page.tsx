import { notFound } from "next/navigation";
import { CustomerHeader } from "@/components/customer/customer-header";
import { ReviewFeed } from "@/components/customer/review-feed";
import { demoVendorsEnabled, hasSupabaseEnv } from "@/lib/env";
import { getReviewAuthorNames, getReviewStats } from "@/lib/reviews";
import { displayProductName } from "@/lib/product-display";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export default async function ProductReviewsPage({ params }: { params: Promise<{ slug: string; id: string }> }) {
  if (!hasSupabaseEnv()) notFound();
  const { slug, id } = await params;
  const admin = supabaseAdmin();
  let vendorQuery = admin.from("vendors").select("id,slug,business_name,is_demo,compliance_documents_due_at")
    .eq("slug", slug).in("status", ["active", "proxy_approved"]).eq("is_store_active", true);
  if (!demoVendorsEnabled()) vendorQuery = vendorQuery.eq("is_demo", false);
  const { data: vendor, error: vendorError } = await vendorQuery.maybeSingle();
  if (vendorError) throw vendorError;
  if (!vendor || (vendor.compliance_documents_due_at && Date.parse(vendor.compliance_documents_due_at) <= Date.now())) notFound();
  const { data: product, error: productError } = await admin.from("products")
    .select("id,name").eq("id", id).eq("vendor_id", vendor.id).is("deleted_at", null).maybeSingle();
  if (productError) throw productError;
  if (!product) notFound();
  const productName = displayProductName(product.name);

  const [{ data: rows, error }, stats] = await Promise.all([
    admin.from("product_reviews").select("customer_id,rating,body,created_at")
      .eq("product_id", product.id).order("created_at", { ascending: false }).limit(50),
    getReviewStats(admin, "product", product.id),
  ]);
  if (error) throw error;
  const authorNames = await getReviewAuthorNames(admin, (rows ?? []).map((review) => review.customer_id));
  const reviews = (rows ?? []).map((review) => ({
    rating: review.rating,
    body: review.body,
    customerName: authorNames.get(review.customer_id) ?? null,
    createdAt: review.created_at,
  }));
  return <div className="customer-app"><CustomerHeader /><main className="cm-page">
    <ReviewFeed
      title={`Reviews for ${productName}`}
      description={`Verified ratings and comments for ${productName} from ${vendor.business_name} orders.`}
      backHref={`/v/${vendor.slug}/i/${product.id}`}
      backLabel={productName}
      averageRating={stats.averageRating}
      reviewCount={stats.reviewCount}
      reviews={reviews}
    />
  </main></div>;
}
