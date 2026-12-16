import { AdminManagedMenu } from "@/components/admin/admin-managed-menu";

export default async function AdminManagedMenuPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <main className="admin-main">
    <div className="admin-page-heading">
      <p className="admin-eyebrow">Platform-managed shop</p>
      <h1 className="mb-2 text-3xl font-black">Manage shop menu</h1>
      <p className="mb-6 text-[var(--text-2)]">Add, edit, remove, or import items for this managed shop.</p>
    </div>
    <AdminManagedMenu vendorId={id} />
  </main>;
}
