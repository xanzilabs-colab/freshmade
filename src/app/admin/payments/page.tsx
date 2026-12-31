import { AdminPayments } from "@/components/admin/admin-payments";

export default function PaymentsPage() {
  return <main className="admin-main">
    <div className="admin-page-heading">
      <p className="admin-eyebrow">Payments</p>
      <h1 className="mb-6 text-3xl font-black">PayShap</h1>
    </div>
    <AdminPayments />
  </main>;
}
