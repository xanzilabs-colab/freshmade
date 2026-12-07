import { AdminCustomers } from "@/components/admin/admin-customers";

export default function CustomersPage() {
  return <main className="mx-auto max-w-6xl px-4 py-8">
    <h1 className="mb-2 text-3xl font-black">Customers</h1>
    <p className="mb-6 text-[var(--text-2)]">Search customers and compare completed order activity and spend.</p>
    <AdminCustomers />
  </main>;
}
