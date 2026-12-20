import { AdminAdCampaigns } from "@/components/admin/admin-ad-campaigns";

export default function AdCampaignsPage() {
  return <main className="admin-main">
    <div className="admin-page-heading"><p className="admin-eyebrow">Advertising</p><h1 className="text-3xl font-black">Ad campaigns</h1><p className="mt-1 text-[var(--text-2)]">Approve paid shop visibility requests and vendor campaigns here. Approved, in-date campaigns appear in the Eats ordering app.</p></div>
    <AdminAdCampaigns />
  </main>;
}
