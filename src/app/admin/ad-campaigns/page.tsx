import { AdminAdCampaigns } from "@/components/admin/admin-ad-campaigns";

export default function AdCampaignsPage() {
  return <main className="admin-main">
    <div className="admin-page-heading"><p className="admin-eyebrow">Advertising</p><h1 className="text-3xl font-black">Ad campaigns</h1><p className="mt-1 text-[var(--text-2)]">Review pending campaigns, inspect live placements, and manage moderation notes.</p></div>
    <AdminAdCampaigns />
  </main>;
}
