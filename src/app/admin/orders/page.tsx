import { AdminOrders } from "@/components/admin/admin-orders";

export default function OrdersPage() {
  return <main className="mx-auto max-w-6xl px-4 py-8">
    <h1 className="mb-2 text-3xl font-black">Order monitoring</h1>
    <p className="mb-6 text-[var(--text-2)]">Review the latest 100 marketplace orders and payment states.</p>
    <AdminOrders />
  </main>;
}
