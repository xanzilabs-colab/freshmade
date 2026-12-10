import Link from "next/link";
import { hasSupabaseEnv } from "@/lib/env";
import { HttpError } from "@/lib/errors";
import { requireRole } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { zar } from "@/lib/money";
import { AdminOverviewRealtime } from "@/components/admin/admin-overview-realtime";

export const dynamic = "force-dynamic";

type PlatformMetrics = {
  customer_count: number;
  vendor_count: number;
  active_vendor_count: number;
  proxy_approved_vendor_count: number;
  pending_vendor_count: number;
  suspended_vendor_count: number;
  revoked_vendor_count: number;
  rejected_vendor_count: number;
  order_count: number;
  completed_order_count: number;
  completed_sales_cents: number;
};

type SupportMetrics = { open_count: number; unread_count: number };

export default async function AdminHome() {
  if (!hasSupabaseEnv()) return <main className="admin-main"><p className="card p-6">Configure Supabase to use the admin portal.</p></main>;
  try {
    await requireRole("admin");
    const admin = supabaseAdmin();
    const [metricsResult, ordersTodayResult, payoutsResult, driverPayoutsResult, supportResult] = await Promise.all([
      admin.rpc("admin_platform_metrics"),
      admin.from("orders").select("id", { count: "exact", head: true }).gte("created_at", new Date(new Date().setHours(0, 0, 0, 0)).toISOString()),
      admin.from("payouts").select("id", { count: "exact", head: true }).eq("status", "requested"),
      admin.from("driver_payouts").select("id", { count: "exact", head: true }).eq("status", "requested"),
      admin.rpc("admin_support_metrics"),
    ]);
    if (metricsResult.error) throw metricsResult.error;
    if (ordersTodayResult.error) throw ordersTodayResult.error;
    if (payoutsResult.error) throw payoutsResult.error;
    if (driverPayoutsResult.error) throw driverPayoutsResult.error;
    if (supportResult.error) throw supportResult.error;
    if (!metricsResult.data || typeof metricsResult.data !== "object") throw new Error("Admin metrics returned an invalid response.");
    if (!supportResult.data || typeof supportResult.data !== "object") throw new Error("Admin support metrics returned an invalid response.");
    const metrics = metricsResult.data as PlatformMetrics;
    const support = supportResult.data as SupportMetrics;
    const cards: [string, string | number][] = [
      ["Customers", metrics.customer_count],
      ["Vendors", `${metrics.active_vendor_count} active / ${metrics.vendor_count} total`],
      ["Temporary proxy approvals", metrics.proxy_approved_vendor_count],
      ["Pending approvals", metrics.pending_vendor_count],
      ["Orders today", ordersTodayResult.count ?? 0],
      ["All-time orders", metrics.order_count],
      ["Completed orders", metrics.completed_order_count],
      ["Completed sales*", zar(metrics.completed_sales_cents)],
      ["Payout queue", (payoutsResult.count ?? 0) + (driverPayoutsResult.count ?? 0)],
      ["Open support requests", support.open_count],
      ["Unread support requests", support.unread_count],
      ["Suspended / revoked / rejected", `${metrics.suspended_vendor_count} / ${metrics.revoked_vendor_count} / ${metrics.rejected_vendor_count}`],
    ];
    return <main className="admin-main">
      <AdminOverviewRealtime />
      <div className="admin-page-heading">
        <p className="admin-eyebrow">Overview</p>
        <h1 className="text-3xl font-black">Platform overview</h1>
        <p className="mt-1 text-[var(--text-2)]">Operations, approvals and all-time marketplace performance.</p>
      </div>
      <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map(([label, value]) => <article key={label} className="card admin-metric-card p-5">
          <p className="text-sm text-[var(--text-2)]">{label}</p>
          <strong className="mt-2 block text-2xl">{value}</strong>
        </article>)}
      </div>
      <p className="mt-3 text-xs text-[var(--muted)]">*Completed order item totals after discounts; excludes delivery and service fees.</p>
      <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Link className="card p-5 font-bold" href="/admin/vendors">Review and manage vendors →</Link>
        <Link className="card p-5 font-bold" href="/admin/customers">Search and sort customers →</Link>
        <Link className="card p-5 font-bold" href="/admin/payouts">Process payouts →</Link>
        <Link className="card p-5 font-bold" href="/admin/orders">Monitor orders →</Link>
        <Link className="card p-5 font-bold" href="/admin/support">Review support inbox · {support.unread_count} unread →</Link>
      </div>
    </main>;
  } catch (error) {
    if (error instanceof HttpError && (error.status === 401 || error.status === 403)) {
      return <main className="admin-main"><article className="card p-6"><h1 className="text-2xl font-bold">Admin sign in is required</h1><p className="mt-2 text-[var(--text-2)]">Sign in with an authorized staff account to access operations.</p><Link className="btn btn-primary mt-4" href="/admin/login">Go to sign in</Link></article></main>;
    }
    return <main className="admin-main"><p role="alert" className="card p-6">Could not load admin metrics. Confirm that the latest Supabase migration has been applied.</p></main>;
  }
}
