import { AdminDiscountCodes } from "@/components/admin/admin-discount-codes";

export default function DiscountCodesPage() {
  return <main className="admin-main">
    <div className="admin-page-heading">
      <p className="admin-eyebrow">Customer offers</p>
      <h1 className="text-3xl font-black">Discount codes</h1>
      <p className="mb-6 mt-2 text-[var(--text-2)]">Create social-ready codes for one or more shops and configure eligible items per shop.</p>
    </div>
    <AdminDiscountCodes />
  </main>;
}
