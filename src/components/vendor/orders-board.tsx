"use client";

import { useEffect, useState } from "react";

type CheckoutGroup = { contact_name: string; payment_method: string; payment_status: string };
export type VendorDemoOrder = { id: string; number: number; status: string; fulfilment: string; total_cents: number; created_at: string; ready_eta: string | null; ready_at: string | null; prep_minutes: number; is_immediate: boolean; handoverPin?: string | null; checkout_groups?: CheckoutGroup | CheckoutGroup[] | null; order_items: { name_snapshot: string; quantity: number; line_total_cents: number }[] };
export function VendorOrdersBoard({ readOnly = false, initialOrders = [] }: { readOnly?: boolean; initialOrders?: VendorDemoOrder[] }) {
  const [orders, setOrders] = useState<VendorDemoOrder[]>(initialOrders);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(!readOnly);
  const reload = () => fetch("/api/vendor/orders", { cache: "no-store" }).then(async (response) => {
    const body = await response.json() as { orders?: VendorDemoOrder[]; error?: string };
    if (!response.ok) throw new Error(body.error ?? "Could not load orders.");
    setOrders(body.orders ?? []);
    setError("");
  }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load orders.")).finally(() => setLoading(false));
  useEffect(() => { if (readOnly) return; void reload(); const timer = setInterval(() => { void reload(); }, 12000); return () => clearInterval(timer); }, [readOnly]);
  async function act(orderId: string, action: string, pin?: string) {
    if (readOnly) return;
    const response = await fetch("/api/vendor/orders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderId, action, ...(pin ? { pin } : {}) }) });
    const body = await response.json() as { error?: string };
    if (!response.ok) setError(body.error ?? "Could not update order.");
    await reload();
  }
  const groups = [["New", ["awaiting_vendor"]], ["Preparing", ["preparing"]], ["Ready", ["ready"]], ["History", ["delivered", "collected", "declined", "cancelled", "expired", "no_show"]]] as const;
  return <div className="vendor-orders-board">{error && <p role="alert" className="vendor-orders-error mb-4 rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]">{error}</p>}{loading && <div className="skeleton h-32" />}{groups.map(([label, states]) => {
    const list = orders.filter((order) => states.includes(order.status as never));
    if (!list.length && label !== "New" && label !== "Preparing" && label !== "Ready") return null;
    return <section key={label} className={`vendor-order-group vendor-order-group--${label.toLowerCase()}`}><h2 className="mb-3 text-lg font-extrabold">{label} <span className="text-sm text-[var(--muted)]">{list.length}</span></h2>{list.length ? <div className="space-y-3">{list.map((order) => { const checkoutGroup = Array.isArray(order.checkout_groups) ? order.checkout_groups[0] : order.checkout_groups; return <article key={order.id} className="card p-4"><div className="flex items-start justify-between"><div><h3 className="font-bold">Order #{order.number}</h3><p className="text-sm text-[var(--text-2)]">{checkoutGroup?.contact_name} · {order.fulfilment}</p></div><strong>{checkoutGroup?.payment_method === "cash" ? "Cash" : checkoutGroup?.payment_status}</strong></div><ul className="my-3 text-sm">{order.order_items.map((item, index) => <li key={`${item.name_snapshot}-${index}`}>{item.quantity} × {item.name_snapshot}</li>)}</ul>{!readOnly && order.status === "ready" && order.handoverPin && <section className="mb-3 rounded-xl border-2 border-[var(--accent-500)] bg-[var(--accent-100)] p-3 text-center"><p className="text-xs font-bold">{order.fulfilment === "delivery" ? "RIDER CODE · check the rider's phone" : "CUSTOMER CODE · check the customer's phone"}</p><p className="font-mono text-3xl font-extrabold tracking-widest">{order.handoverPin.slice(0, 3)} {order.handoverPin.slice(3)}</p></section>}{!readOnly && <div className="flex flex-wrap gap-2">{order.status === "awaiting_vendor" && <><button className="btn btn-primary flex-1" onClick={() => void act(order.id, "accept")}>Accept · {order.is_immediate ? "Ready now" : "20 min"}</button><button className="btn btn-secondary flex-1" onClick={() => void act(order.id, "decline")}>Decline</button></>}{order.status === "preparing" && <button className="btn btn-primary w-full" onClick={() => void act(order.id, "ready")}>Mark ready</button>}{order.status === "ready" && order.fulfilment === "collection" && <><button className="btn btn-primary flex-1" onClick={() => { const pin = window.prompt("Optional: enter the customer's code."); void act(order.id, "collected", pin?.trim() || undefined); }}>Customer collected</button>{order.ready_at && Date.now() - new Date(order.ready_at).getTime() >= 45 * 60_000 && <button className="btn btn-secondary flex-1" onClick={() => { if (window.confirm("Mark as not collected? You will still be paid if the customer paid online.")) void act(order.id, "no_show"); }}>No-show</button>}</>}</div>}</article>; })}</div> : <p className="card p-4 text-sm text-[var(--muted)]">No {label.toLowerCase()} orders.</p>}</section>;
  })}</div>;
}
