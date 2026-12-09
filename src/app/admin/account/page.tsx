import Link from "next/link";
import { AdminAccount } from "@/components/admin/admin-account";
import { requireRole } from "@/lib/auth";
import { hasSupabaseEnv } from "@/lib/env";
import { HttpError } from "@/lib/errors";

export const dynamic = "force-dynamic";

export default async function AdminAccountPage() {
  if (!hasSupabaseEnv()) return <main className="admin-main"><p className="card p-6">Configure Supabase to use the admin portal.</p></main>;
  try {
    await requireRole("admin");
    return <main className="admin-main">
      <div className="admin-page-heading">
        <p className="admin-eyebrow">Admin settings</p>
        <h1 className="text-3xl font-black">Account and notifications</h1>
        <p className="mt-1 text-[var(--text-2)]">Manage this device’s permissions, WhatsApp alerts and admin session.</p>
      </div>
      <AdminAccount />
    </main>;
  } catch (error) {
    if (error instanceof HttpError && (error.status === 401 || error.status === 403)) {
      return <main className="admin-main"><article className="card p-6"><h1 className="text-2xl font-bold">Admin sign in is required</h1><p className="mt-2 text-[var(--text-2)]">Sign in with an authorized staff account to access account settings.</p><Link className="btn btn-primary mt-4" href="/admin/login">Go to sign in</Link></article></main>;
    }
    return <main className="admin-main"><p role="alert" className="card p-6">Could not load admin account settings.</p></main>;
  }
}
