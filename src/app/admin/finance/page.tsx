import { AdminReconciliation } from "@/components/admin/admin-reconciliation";

export default function FinancePage() {
  return <main className="admin-main">
    <div className="admin-page-heading">
      <p className="admin-eyebrow">Finance</p>
      <h1 className="text-3xl font-black">Finance &amp; reconciliation</h1>
      <p className="mt-1 text-[var(--text-2)]">Manage merchant subscriptions, COD cash settlements and vendor payout balances.</p>
    </div>
    <AdminReconciliation />
  </main>;
}
