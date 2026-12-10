import { AdminPromotionBanners } from "@/components/admin/admin-promotion-banners";

export default function PromotionsPage() {
  return <main className="admin-main">
    <div className="admin-page-heading">
      <p className="admin-eyebrow">Customer experience</p>
      <h1 className="text-3xl font-black">Homepage promotion banners</h1>
      <p className="mb-6 mt-2 text-[var(--text-2)]">Create and schedule carousel campaigns. Vendor discounts remain on their shop and item pages.</p>
    </div>
    <AdminPromotionBanners />
  </main>;
}
