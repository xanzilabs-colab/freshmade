import { AdminRevenueReport } from "@/components/admin/admin-revenue-report";

export default function RevenuePage() {
  return <main className="admin-main">
    <div className="admin-page-heading">
      <p className="admin-eyebrow">Finance</p>
      <h1 className="text-3xl font-black">Revenue</h1>
      <p className="mt-1 text-[var(--text-2)]">Platform revenue, vendor and driver allocations, outstanding balances, and refunds.</p>
    </div>
    <AdminRevenueReport />
  </main>;
}
