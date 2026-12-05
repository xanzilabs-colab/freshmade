"use client";

import { useEffect, useState } from "react";

type Order = { id: string; number: number; status: string; fulfilment: string; total_cents: number; created_at: string; ready_at: string | null; is_immediate: boolean; handoverPin: string | null; checkout_groups?: { contact_name: string; payment_method: string; payment_status: string }; order_items: { name_snapshot: string; quantity: number }[] };
export function VendorOrdersBoard() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const reload = () => fetch("/api/vendor/orders", { cache: "no-store" }).then(async (response) => {
    const body = await response.json() as { orders?: Order[]; error?: string };
    if (!response.ok) throw new Error(body.error ?? "Could not load orders.");
    setOrders(body.orders ?? []);
    setError("");
  }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load orders.")).finally(() => setLoading(false));
  useEffect(() => { void reload(); const timer = setInterval(() => { void reload(); }, 12000); return () => clearInterval(timer); }, []);
  async function act(orderId: string, action: string, pin?: string) {
    const response = await fetch("/api/vendor/orders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderId, action, ...(pin ? { pin } : {}) }) });
    const body = await response.json() as { error?: string };
    if (!response.ok) setError(body.error ?? "Could not update order.");
    await reload();
  }
  const groups = [["New", ["awaiting_vendor"]], ["Preparing", ["preparing"]], ["Ready", ["ready"]], ["History", ["delivered", "collected", "declined", "cancelled", "expired", "no_show"]]] as const;
  return <div>{error && <p role="alert" className="mb-4 rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]">{error}</p>}{loading && <div className="skeleton h-32" />}{groups.map(([label, states]) => {
    const list = orders.filter((order) => states.includes(order.status as never));
    if (!list.length && label !== "New" && label !== "Preparing" && label !== "Ready") return null;
    return <section key={label} className="mb-7"><h2 className="mb-3 text-lg font-extrabold">{label} <span className="text-sm text-[var(--muted)]">{list.length}</span></h2>{list.length ? <div className="space-y-3">{list.map((order) => <article key={order.id} className="card p-4"><div className="flex items-start justify-between"><div><h3 className="font-bold">Order #{order.number}</h3><p className="text-sm text-[var(--text-2)]">{order.checkout_groups?.contact_name} · {order.fulfilment}</p></div><strong>{order.checkout_groups?.payment_method === "cash" ? "Cash" : order.checkout_groups?.payment_status}</strong></div><ul className="my-3 text-sm">{order.order_items.map((item, index) => <li key={`${item.name_snapshot}-${index}`}>{item.quantity} × {item.name_snapshot}</li>)}</ul>{order.status === "ready" && order.handoverPin && <section className="mb-3 rounded-xl border-2 border-[var(--accent-500)] bg-[var(--accent-100)] p-3 text-center"><p className="text-xs font-bold">{order.fulfilment === "delivery" ? "RIDER CODE · check the rider's phone" : "CUSTOMER CODE · check the customer's phone"}</p><p className="font-mono text-3xl font-extrabold tracking-widest">{order.handoverPin.slice(0, 3)} {order.handoverPin.slice(3)}</p></section>}<div className="flex flex-wrap gap-2">{order.status === "awaiting_vendor" && <><button className="btn btn-primary flex-1" onClick={() => void act(order.id, "accept")}>Accept · {order.is_immediate ? "Ready now" : "20 min"}</button><button className="btn btn-secondary flex-1" onClick={() => void act(order.id, "decline")}>Decline</button></>}{order.status === "preparing" && <button className="btn btn-primary w-full" onClick={() => void act(order.id, "ready")}>Mark ready</button>}{order.status === "ready" && order.fulfilment === "collection" && <><button className="btn btn-primary flex-1" onClick={() => { const pin = window.prompt("Optional: enter the customer's code."); void act(order.id, "collected", pin?.trim() || undefined); }}>Customer collected</button>{order.ready_at && Date.now() - new Date(order.ready_at).getTime() >= 45 * 60_000 && <button className="btn btn-secondary flex-1" onClick={() => { if (window.confirm("Mark as not collected? You will still be paid if the customer paid online.")) void act(order.id, "no_show"); }}>No-show</button>}</>}</div></article>)}</div> : <p className="card p-4 text-sm text-[var(--muted)]">No {label.toLowerCase()} orders.</p>}</section>;
  })}</div>;
}
