import { notFound } from "next/navigation";
import { CustomerHeader } from "@/components/customer/customer-header";
import { ReviewFeed } from "@/components/customer/review-feed";
import { demoVendorsEnabled, hasSupabaseEnv } from "@/lib/env";
import { getReviewAuthorNames, getReviewStats } from "@/lib/reviews";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export default async function ShopReviewsPage({ params }: { params: Promise<{ slug: string }> }) {
  if (!hasSupabaseEnv()) notFound();
  const { slug } = await params;
  const admin = supabaseAdmin();
  let vendorQuery = admin.from("vendors").select("id,slug,business_name,is_demo,compliance_documents_due_at")
    .eq("slug", slug).in("status", ["active", "proxy_approved"]).eq("is_store_active", true);
  if (!demoVendorsEnabled()) vendorQuery = vendorQuery.eq("is_demo", false);
  const { data: vendor, error: vendorError } = await vendorQuery.maybeSingle();
  if (vendorError) throw vendorError;
  if (!vendor || (vendor.compliance_documents_due_at && Date.parse(vendor.compliance_documents_due_at) <= Date.now())) notFound();

  const [{ data: rows, error }, stats] = await Promise.all([
    admin.from("shop_reviews").select("customer_id,rating,body,tags,photo_paths,created_at")
      .eq("vendor_id", vendor.id).order("created_at", { ascending: false }).limit(50),
    getReviewStats(admin, "shop", vendor.id),
  ]);
  if (error) throw error;
  const authorNames = await getReviewAuthorNames(admin, (rows ?? []).map((review) => review.customer_id));
  const reviews = (rows ?? []).map((review) => ({
    rating: review.rating,
    body: review.body,
    tags: review.tags ?? [],
    customerName: authorNames.get(review.customer_id) ?? null,
    createdAt: review.created_at,
    photos: (review.photo_paths ?? []).map((path: string) => admin.storage.from("review-images").getPublicUrl(path).data.publicUrl),
  }));
  return <div className="customer-app"><CustomerHeader /><main className="cm-page">
    <ReviewFeed
      title={`Reviews for ${vendor.business_name}`}
      description="Ratings and comments from customers who completed an order with this shop."
      backHref={`/v/${vendor.slug}`}
      backLabel={vendor.business_name}
      averageRating={stats.averageRating}
      reviewCount={stats.reviewCount}
      reviews={reviews}
    />
  </main></div>;
}
