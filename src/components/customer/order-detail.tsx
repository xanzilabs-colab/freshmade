"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { zar } from "@/lib/money";
import { CustomerSession } from "./cart-store";
import { PushSubscribe } from "./push-subscribe";

type Details = {
  order: { id: string; number: number; status: string; fulfilment: string; subtotal_cents: number; discount_cents: number; delivery_fee_cents: number; ready_eta: string | null; cancel_reason: string | null; vendors?: { business_name: string } | null; order_items: { name_snapshot: string; quantity: number; line_total_cents: number }[] };
  group: { service_fee_cents: number; payment_method: string; payment_status: string } | null;
  pin: string | null;
  collectionLocation: { landmark_note: string | null } | null;
};
export function OrderDetail({ id }: { id: string }) {
  const [data, setData] = useState<Details | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const reload = useCallback(() => fetch(`/api/orders/${id}`, { cache: "no-store" }).then(async (response) => {
    const body = await response.json() as Details & { error?: string };
    if (!response.ok) throw new Error(body.error ?? "Could not load this order.");
    setData(body);
    setError("");
  }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load this order.")), [id]);
  useEffect(() => {
    void reload();
    const timer = window.setInterval(() => { void reload(); }, 10000);
    return () => window.clearInterval(timer);
  }, [reload]);
  async function cancel() {
    setBusy(true);
    const response = await fetch(`/api/orders/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "cancel" }) });
    const body = await response.json() as { error?: string };
    if (!response.ok) setError(body.error ?? "Could not cancel this order.");
    else await reload();
    setBusy(false);
  }
  if (error && !data) return <main className="mx-auto max-w-xl p-5"><Link href="/orders">← Orders</Link><p className="mt-8 rounded-xl bg-[var(--danger-bg)] p-4 text-[var(--danger)]">{error}</p></main>;
  if (!data) return <main className="mx-auto max-w-xl p-5"><div className="skeleton h-60" /></main>;
  const order = data.order;
  const active = ["pending_payment", "awaiting_vendor", "preparing", "ready", "picked_up", "out_for_delivery"].includes(order.status);
  const pinTitle = order.fulfilment === "collection" ? "Show this collection code to the vendor" : "Give this code to your rider only when your food arrives";
  return (
    <><CustomerSession /><main className="mx-auto min-h-screen max-w-xl px-4 pb-40">
      <header className="flex h-14 items-center border-b border-[var(--line)]"><Link className="font-bold text-[var(--primary-700)]" href="/orders">← Your orders</Link></header>
      <div className="my-6 rounded-3xl bg-[var(--primary-900)] p-6 text-white"><p className="text-sm opacity-80">Order #{order.number}</p><h1 className="mt-2 text-2xl font-black">{order.status === "out_for_delivery" ? "On the way" : order.status.replaceAll("_", " ")}</h1><p className="mt-2">{order.vendors?.business_name}</p></div>
      {["ready", "picked_up", "out_for_delivery"].includes(order.status) && data.pin && <section className="rounded-2xl border-2 border-[var(--primary-600)] bg-[var(--primary-50)] p-4 text-center"><p className="text-sm font-bold text-[var(--primary-900)]">{pinTitle}</p><p className="mt-1 font-mono text-4xl font-black tracking-[.15em] text-[var(--primary-900)]">{data.pin.slice(0, 3)} {data.pin.slice(3)}</p></section>}
      {order.fulfilment === "collection" && data.collectionLocation?.landmark_note && <p className="card mt-4 p-4">Pickup: {data.collectionLocation.landmark_note}</p>}
      <section className="card mt-4 p-4"><h2 className="font-bold">Your items</h2>{order.order_items.map((item, index) => <div key={`${item.name_snapshot}-${index}`} className="mt-3 flex justify-between text-sm"><span>{item.quantity} × {item.name_snapshot}</span><strong>{zar(item.line_total_cents)}</strong></div>)}</section>
      <section className="card mt-4 space-y-3 p-4"><div className="flex justify-between"><span>Items</span><strong>{zar(order.subtotal_cents - order.discount_cents)}</strong></div><div className="flex justify-between"><span>Delivery</span><strong>{zar(order.delivery_fee_cents)}</strong></div><div className="flex justify-between"><span>Service</span><strong>{zar(data.group?.service_fee_cents ?? 0)}</strong></div><p className="border-t border-[var(--line)] pt-3 text-sm">Payment: {data.group?.payment_method === "eft" ? "Instant EFT" : data.group?.payment_method} · {data.group?.payment_status}</p></section>
      {order.cancel_reason && <p className="mt-4 rounded-xl bg-[var(--warn-bg)] p-3 text-sm text-[var(--warn)]">{order.cancel_reason}</p>}
      {active && ["pending_payment", "awaiting_vendor"].includes(order.status) && <button className="btn btn-secondary mt-4 w-full" disabled={busy} onClick={cancel}>{busy ? "Cancelling…" : "Cancel order"}</button>}
      {error && <p className="mt-3 text-sm text-[var(--danger)]" role="alert">{error}</p>}
      <PushSubscribe />
      <Link href="/orders" className="btn btn-primary mt-4 w-full">All my orders</Link>
    </main></>
  );
}
