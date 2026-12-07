import { DriverApplications } from "@/components/admin/driver-applications";

export default function DriverApplicationsPage() {
  return <main className="admin-main">
    <div className="admin-page-heading">
      <p className="admin-eyebrow">People</p>
      <h1 className="text-3xl font-black">Driver applications</h1>
      <p className="mt-2 text-[var(--text-2)]">Review applications before granting driver-portal access.</p>
    </div>
    <DriverApplications />
  </main>;
}
