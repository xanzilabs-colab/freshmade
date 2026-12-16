import { AdminManagedOrders } from "@/components/admin/admin-managed-orders";

export default function ManagedOrdersPage() {
  return <main className="admin-main">
    <div className="admin-page-heading">
      <p className="admin-eyebrow">Operations</p>
      <h1 className="mb-2 text-3xl font-black">Platform-managed orders</h1>
      <p className="mb-6 text-[var(--text-2)]">Orders are grouped by shop and use the same fulfilment, payment, and handover workflow as the vendor app.</p>
    </div>
    <AdminManagedOrders />
  </main>;
}
