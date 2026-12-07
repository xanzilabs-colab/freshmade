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

  return <main className="driver-main"><div className="driver-page">
    <h1 className="driver-h1">Delivery history</h1>
    <p className="driver-sub">Your completed deliveries.</p>
    {profile.is_demo && <p className="driver-notice">Fictional demo deliveries. They do not represent real customers or payouts.</p>}
    <section className="driver-section">
      <div className="driver-section-heading"><h2>Completed orders</h2><span>{orders?.length ?? 0} deliveries</span></div>
      {orders?.length ? orders.map((order) => <article className="driver-card driver-history-card" key={order.id}>
        <div className="driver-job-head">
          <div><b>{oneRelation(order.vendors)?.business_name ?? "Local vendor"}</b><small>Order #{order.number} · <time>{new Intl.DateTimeFormat("en-ZA", { dateStyle: "medium", timeStyle: "short" }).format(new Date(order.created_at))}</time></small></div>
          {profile.is_demo && <span className="driver-earn">{zar(earnings.get(order.id) ?? 0)}<small>demo estimate</small></span>}
        </div>
        <div className="driver-items">{order.order_items.map((item, index) => <div key={`${item.name_snapshot}-${index}`}>{item.quantity} × {item.name_snapshot}</div>)}</div>
        <span className="driver-chip driver-chip-green">{order.status === "collected" ? "Collection completed" : "Delivered"}</span>
      </article>) : <div className="driver-card driver-empty"><span className="driver-empty-icon">↻</span><h3>No completed deliveries yet</h3><p>Once you complete a delivery, it will show up here.</p></div>}
    </section>
  </div></main>;
}
