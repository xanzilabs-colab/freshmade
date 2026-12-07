import { AdminPayouts } from "@/components/admin/admin-payouts";

export default function PayoutsPage() {
  return <main className="admin-main">
    <div className="admin-page-heading">
      <p className="admin-eyebrow">Finance</p>
      <h1 className="mb-6 text-3xl font-black">Payout queue</h1>
    </div>
    <AdminPayouts />
  </main>;
}
