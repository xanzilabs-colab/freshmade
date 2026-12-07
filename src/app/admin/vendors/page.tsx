import { AdminVendors } from "@/components/admin/admin-vendors";

export default function VendorsPage() {
  return <main className="admin-main">
    <div className="admin-page-heading">
      <p className="admin-eyebrow">Marketplace</p>
      <h1 className="text-3xl font-black">Vendor approvals and management</h1>
      <p className="mb-6 mt-2 text-[var(--text-2)]">Submissions require manual review. Check the ID, selfie, and proof of account before approving. Suspended and revoked vendors are hidden from customer ordering.</p>
    </div>
    <AdminVendors />
  </main>;
}
