import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { zar } from "@/lib/money";
import { oneRelation } from "@/lib/supabase/relations";

export const dynamic = "force-dynamic";

export default async function DriverHistoryPage() {
  const user = await requireRole("driver");
  const admin = supabaseAdmin();
  const { data: profile, error: profileError } = await admin.from("driver_profiles")
    .select("is_demo").eq("user_id", user.id).single();
  if (profileError) throw profileError;
  const { data: orders, error: ordersError } = await admin.from("orders")
    .select("id,number,status,created_at,vendors(business_name),order_items(name_snapshot,quantity)")
    .eq("driver_id", user.id).eq("is_demo", profile.is_demo)
    .in("status", ["delivered", "collected"])
    .order("created_at", { ascending: false }).limit(100);
  if (ordersError) throw ordersError;

  const orderIds = (orders ?? []).map((order) => order.id);
  const { data: walletEntries, error: walletError } = profile.is_demo && orderIds.length
    ? await admin.from("driver_demo_wallet_entries").select("order_id,amount_cents")
      .eq("driver_id", user.id).in("order_id", orderIds)
    : { data: [], error: null };
  if (walletError) throw walletError;
  const earnings = new Map((walletEntries ?? []).map((entry) => [entry.order_id, entry.amount_cents]));

  return <main className="mx-auto max-w-3xl px-4 py-6">
    <Link href="/driver" className="text-sm font-bold text-[var(--primary-700)]">← Delivery board</Link>
    <h1 className="my-5 text-3xl font-black">Delivery history</h1>
    {profile.is_demo && <p className="mb-5 rounded-xl bg-[var(--warn-bg)] p-3 text-sm text-[var(--warn)]">Fictional demo deliveries. They do not represent real customers or payouts.</p>}
    {orders?.length ? <div className="space-y-3">{orders.map((order) => <article className="card p-4" key={order.id}>
      <div className="flex items-start justify-between gap-4">
        <div><p className="font-extrabold">{oneRelation(order.vendors)?.business_name} · #{order.number}</p><p className="mt-1 text-sm capitalize text-[var(--text-2)]">{order.status}</p></div>
        {profile.is_demo && <strong className="whitespace-nowrap">{zar(earnings.get(order.id) ?? 0)}</strong>}
      </div>
      <ul className="mt-3 space-y-1 text-sm">{order.order_items.map((item, index) => <li key={`${item.name_snapshot}-${index}`}>{item.quantity} × {item.name_snapshot}</li>)}</ul>
      <time className="mt-3 block text-xs text-[var(--muted)]">{new Intl.DateTimeFormat("en-ZA", { dateStyle: "medium", timeStyle: "short" }).format(new Date(order.created_at))}</time>
    </article>)}</div> : <p className="card p-5 text-[var(--text-2)]">No completed deliveries yet.</p>}
  </main>;
}
