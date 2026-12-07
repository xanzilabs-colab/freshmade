import { AdminSupportSettings } from "../support-settings";

export default function SupportSettingsPage() {
  return <main className="admin-main">
    <div className="admin-page-heading">
      <p className="admin-eyebrow">Operations</p>
      <h1 className="mb-2 text-3xl font-black">Support settings</h1>
      <p className="mb-6 text-[var(--text-2)]">Manage reporter categories, upload limits, retention, and response targets.</p>
    </div>
    <AdminSupportSettings />
  </main>;
}
