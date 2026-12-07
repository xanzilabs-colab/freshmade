import { AdminSupportInbox } from "./support-inbox";

export default function AdminSupportPage() {
  return <main className="admin-main">
    <div className="admin-page-heading">
      <p className="admin-eyebrow">Operations</p>
      <h1 className="text-3xl font-black">Support inbox</h1>
      <p className="mt-1 text-[var(--text-2)]">Triage and respond to customer, driver, and vendor requests.</p>
    </div>
    <AdminSupportInbox />
  </main>;
}
