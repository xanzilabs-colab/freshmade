import { DriverManagement } from "@/components/admin/driver-management";

export default function DriverApplicationsPage() {
  return <main className="admin-main">
    <div className="admin-page-heading">
      <p className="admin-eyebrow">People</p>
      <h1 className="text-3xl font-black">Driver management</h1>
      <p className="mt-2 text-[var(--text-2)]">Review driver applications and manage manually vetted accounts.</p>
    </div>
    <DriverManagement />
  </main>;
}
