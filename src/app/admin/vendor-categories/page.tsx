import { AdminVendorCategorySettings } from "@/components/admin/admin-vendor-category-settings";

export default function VendorCategoriesPage() {
  return <main className="admin-main">
    <div className="admin-page-heading">
      <p className="admin-eyebrow">Vendor setup</p>
      <h1 className="mb-6 text-3xl font-black">Vendor categories</h1>
    </div>
    <AdminVendorCategorySettings />
  </main>;
}
