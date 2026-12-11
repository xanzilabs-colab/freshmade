import { AdminRefunds } from "@/components/admin/admin-refunds";

export default function RefundsPage() {
  return <main className="admin-main">
    <div className="admin-page-heading">
      <p className="admin-eyebrow">Payments</p>
      <h1 className="mb-2 text-3xl font-black">Refunds</h1>
      <p className="mb-6 text-[var(--text-2)]">Review paid orders and initiate full or partial refunds.</p>
    </div>
    <AdminRefunds />
  </main>;
}
