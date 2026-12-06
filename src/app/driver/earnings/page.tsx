import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { getDriverWallet } from "@/lib/driver-wallet";
import { zar } from "@/lib/money";

export const dynamic = "force-dynamic";

export default async function DriverEarningsPage() {
  const user = await requireRole("driver");
  const { data: profile, error } = await supabaseAdmin().from("driver_profiles")
    .select("is_demo").eq("user_id", user.id).single();
  if (error) throw error;
  const wallet = await getDriverWallet(user.id, profile.is_demo);

  return <main className="mx-auto max-w-3xl px-4 py-6">
    <Link href="/driver" className="text-sm font-bold text-[var(--primary-700)]">← Delivery board</Link>
    <h1 className="my-5 text-3xl font-black">{profile.is_demo ? "Demo earnings wallet" : "Earnings"}</h1>
    {profile.is_demo
      ? <p className="mb-5 rounded-xl bg-[var(--warn-bg)] p-3 text-sm text-[var(--warn)]">These are fictional delivery estimates for demonstration only. They are not real earnings and cannot be withdrawn.</p>
      : <p className="mb-5 rounded-xl bg-[var(--info-bg)] p-3 text-sm text-[var(--info)]">Driver payouts are not enabled for this account yet.</p>}
    <div className="grid gap-3 sm:grid-cols-2">
      <section className="card p-4"><p className="text-sm text-[var(--text-2)]">{profile.is_demo ? "Demo earnings" : "Available"}</p><strong className="mt-2 block text-2xl">{zar(wallet.available_cents)}</strong></section>
      <section className="card p-4"><p className="text-sm text-[var(--text-2)]">{profile.is_demo ? "Pending demo deliveries" : "Pending"}</p><strong className="mt-2 block text-2xl">{zar(wallet.pending_cents)}</strong></section>
    </div>
    <h2 className="mb-3 mt-7 text-xl font-extrabold">Earning activity</h2>
    {wallet.entries.length ? <div className="space-y-3">{wallet.entries.map((entry) => <article className="card flex items-start justify-between gap-4 p-4" key={entry.order_id}>
      <div><p className="font-bold">Order #{entry.order_number ?? entry.order_id.slice(0, 8)}</p><p className="mt-1 text-sm text-[var(--text-2)]">{entry.memo}</p><p className="mt-1 text-xs capitalize text-[var(--muted)]">{entry.status}</p></div>
      <strong className="whitespace-nowrap">{zar(entry.amount_cents)}</strong>
    </article>)}</div> : <p className="card p-5 text-[var(--text-2)]">No earnings activity yet.</p>}
  </main>;
}
