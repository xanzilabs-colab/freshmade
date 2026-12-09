import { AdminPayouts } from "@/components/admin/admin-payouts";

export default function PayoutsPage() {
  return <main className="admin-main">
    <div className="admin-page-heading">
      <p className="admin-eyebrow">Finance</p>
      <h1 className="text-3xl font-black">Payout requests</h1>
      <p className="mt-1 text-[var(--text-2)]">Review vendor and driver requests, payment references and recorded Paystack transfer status.</p>
    </div>
    <AdminPayouts />
  </main>;
}
