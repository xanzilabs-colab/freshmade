"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { zar } from "@/lib/money";
import { PushSubscribe } from "./push-subscribe";
import { CustomerHeader } from "./customer-header";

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
  if (error && !data) return <div className="customer-app cm-order-detail-page"><CustomerHeader backHref="/orders" backLabel="Orders" /><main className="cm-page"><p className="cm-form-error">{error}</p></main></div>;
  if (!data) return <div className="customer-app cm-order-detail-page"><CustomerHeader backHref="/orders" backLabel="Orders" /><main className="cm-page"><div className="cm-order-skeleton" /></main></div>;
  const order = data.order;
  const active = ["pending_payment", "awaiting_vendor", "preparing", "ready", "picked_up", "out_for_delivery"].includes(order.status);
  const pinTitle = order.fulfilment === "collection" ? "Show this collection code to the vendor" : "Give this code to your rider only when your food arrives";
  return <div className="customer-app cm-order-detail-page">
    <CustomerHeader backHref="/orders" backLabel="Your orders" />
    <main className="cm-page">
      <section className="cm-order-hero"><p>ORDER #{order.number}</p><h1>{order.status === "out_for_delivery" ? "On the way" : order.status.replaceAll("_", " ")}</h1><span>{order.vendors?.business_name}</span></section>
      {["ready", "picked_up", "out_for_delivery"].includes(order.status) && data.pin && <section className="cm-dropoff-pin"><p>{pinTitle}</p><strong>{data.pin.slice(0, 3)} {data.pin.slice(3)}</strong></section>}
      {order.fulfilment === "collection" && data.collectionLocation?.landmark_note && <p className="cm-order-note">Pickup: {data.collectionLocation.landmark_note}</p>}
      <section className="cm-order-section"><h2>Your items</h2>{order.order_items.map((item, index) => <div key={`${item.name_snapshot}-${index}`} className="cm-order-line"><span>{item.quantity} × {item.name_snapshot}</span><strong>{zar(item.line_total_cents)}</strong></div>)}</section>
      <section className="cm-order-section">
        <h2>Payment summary</h2>
        <div className="cm-summary-row"><span>Items</span><strong>{zar(order.subtotal_cents - order.discount_cents)}</strong></div>
        {order.discount_cents > 0 && <div className="cm-summary-row cm-summary-row--saving"><span>Promotions</span><strong>−{zar(order.discount_cents)}</strong></div>}
        <div className="cm-summary-row"><span>Delivery</span><strong>{zar(order.delivery_fee_cents)}</strong></div>
        <div className="cm-summary-row"><span>Service</span><strong>{zar(data.group?.service_fee_cents ?? 0)}</strong></div>
        <div className="cm-summary-row cm-summary-total"><span>Total</span><strong>{zar(order.subtotal_cents - order.discount_cents + order.delivery_fee_cents + (data.group?.service_fee_cents ?? 0))}</strong></div>
        <p className="cm-order-payment">Payment: {data.group?.payment_method === "eft" ? "Instant EFT" : data.group?.payment_method} · {data.group?.payment_status}</p>
      </section>
      {order.cancel_reason && <p className="cm-cart-warning">{order.cancel_reason}</p>}
      {active && ["pending_payment", "awaiting_vendor"].includes(order.status) && <button className="cm-button cm-button--secondary" disabled={busy} onClick={cancel}>{busy ? "Cancelling…" : "Cancel order"}</button>}
      {error && <p className="cm-form-error" role="alert">{error}</p>}
      <PushSubscribe />
      <Link href="/orders" className="cm-button cm-order-return">All my orders</Link>
    </main>
  </div>;
}
