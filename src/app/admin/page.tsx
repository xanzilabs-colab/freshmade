import Link from "next/link";
import { hasSupabaseEnv } from "@/lib/env";
import { requireRole } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export default async function AdminHome() {
  if (!hasSupabaseEnv()) return <main className="mx-auto max-w-5xl p-6">Configure Supabase to use the admin portal.</main>;
  try {
    await requireRole("admin");
    const admin = supabaseAdmin();
    const [orders, vendors, reviews, payouts] = await Promise.all([
      admin.from("orders").select("id", { count: "exact", head: true }).gte("created_at", new Date(new Date().setHours(0, 0, 0, 0)).toISOString()),
      admin.from("vendors").select("id", { count: "exact", head: true }).eq("status", "active"),
      admin.from("vendors").select("id", { count: "exact", head: true }).eq("status", "pending_review"),
      admin.from("payouts").select("id", { count: "exact", head: true }).eq("status", "requested"),
    ]);
    return <main className="mx-auto max-w-5xl px-4 py-8"><h1 className="text-3xl font-black">Platform overview</h1><p className="mt-1 text-[var(--text-2)]">Operations and approvals</p><div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{[["Orders today", orders.count], ["Live vendors", vendors.count], ["Pending reviews", reviews.count], ["Payout queue", payouts.count]].map(([label, count]) => <article key={String(label)} className="card p-5"><p className="text-sm text-[var(--text-2)]">{label}</p><strong className="mt-2 block text-3xl">{count ?? 0}</strong></article>)}</div><div className="mt-6 grid gap-3 sm:grid-cols-3"><Link className="card p-5 font-bold" href="/admin/vendors">Review vendors →</Link><Link className="card p-5 font-bold" href="/admin/payouts">Process payouts →</Link><Link className="card p-5 font-bold" href="/admin/orders">Monitor orders →</Link></div></main>;
  } catch {
    return <main className="mx-auto max-w-5xl p-6">Admin sign in is required.</main>;
  }
}
