import { AdminOrders } from "@/components/admin/admin-orders";

export default function OrdersPage() {
  return <main className="admin-main">
    <div className="admin-page-heading">
      <p className="admin-eyebrow">Operations</p>
      <h1 className="mb-2 text-3xl font-black">Order monitoring</h1>
      <p className="mb-6 text-[var(--text-2)]">Review the latest 100 marketplace orders and payment states.</p>
    </div>
    <AdminOrders />
  </main>;
}
