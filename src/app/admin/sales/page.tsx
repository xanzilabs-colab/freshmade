import { AdminSalesReport } from "@/components/admin/admin-sales-report";

export default function SalesPage() {
  return <main className="admin-main">
    <div className="admin-page-heading">
      <p className="admin-eyebrow">Finance</p>
      <h1 className="text-3xl font-black">Sales</h1>
      <p className="mt-1 text-[var(--text-2)]">Order sales and allocations, filterable by South African date range.</p>
    </div>
    <AdminSalesReport />
  </main>;
}
