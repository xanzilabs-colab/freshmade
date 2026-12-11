"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { zar } from "@/lib/money";
import { useCart } from "./cart-store";
import { PushSubscribe } from "./push-subscribe";
import { CustomerHeader, CustomerPageBack } from "./customer-header";
import { OrderDetailLoadingSkeleton } from "./customer-loading-skeletons";
import { optionSummary, type OptionSnapshot } from "@/lib/product-options";
import { requireSavedCustomerSession } from "@/lib/customer-session";
import { useRealtimeRefresh } from "@/lib/realtime/use-realtime-refresh";
import { customerOrderStep, customerOrderStatusLabel, customerOrderSteps } from "@/lib/customer-order-status";

type OrderLine = { product_id: string; name_snapshot: string; quantity: number; unit_price_cents: number; line_total_cents: number; options_snapshot: OptionSnapshot[] };
type Order = {
  id: string;
  number: number;
  status: string;
  fulfilment: string;
  total_cents: number;
  payment_method: string;
  payment_option: string;
  payment_status: string;
  subtotal_cents: number;
  discount_cents: number;
  delivery_fee_cents: number;
  delivery_landmark: string | null;
  delivery_note: string | null;
  contact_name: string;
  created_at: string;
  ready_eta: string | null;
  cancel_reason: string | null;
  vendor_id: string;
  vendors?: { business_name: string; slug: string } | null;
  order_items: OrderLine[];
};
type Details = {
  order: Order;
  group: { service_fee_cents: number; payment_method: string; payment_status: string } | null;
  pin: string | null;
  collectionLocation: { landmark_note: string | null } | null;
};
type SupportStatus = { eligible: boolean; existingTicket: { id: string; number: number } | null };

export function OrderDetail({ id }: { id: string }) {
  const [data, setData] = useState<Details | null>(null);
  const [supportStatus, setSupportStatus] = useState<SupportStatus | null>(null);
  const [error, setError] = useState("");
  const [sessionReady, setSessionReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const cart = useCart();
  const router = useRouter();
  const reload = useCallback(() => fetch(`/api/orders/${id}`, { cache: "no-store" }).then(async (response) => {
    const body = await response.json() as Details & { error?: string };
    if (!response.ok) throw new Error(body.error ?? "Could not load this order.");
    setData(body);
    setError("");
  }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load this order.")), [id]);
  useRealtimeRefresh({
    channelName: `customer-order-${id}`,
    table: "orders",
    filter: `id=eq.${id}`,
    onChange: reload,
    enabled: sessionReady,
    pollIntervalMs: 5000,
  });

  useEffect(() => {
    let active = true;
    void requireSavedCustomerSession().then(() => {
      if (active) setSessionReady(true);
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : "Could not start your customer session.");
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!sessionReady) return;
    void reload();
  }, [reload, sessionReady]);

  useEffect(() => {
    if (!sessionReady) return;
    let active = true;
    fetch(`/api/support/order-status?orderId=${encodeURIComponent(id)}`, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) return;
        const body = await response.json() as SupportStatus;
        if (active) setSupportStatus(body);
      }).catch(() => undefined);
    return () => { active = false; };
  }, [id, sessionReady]);

  async function cancel() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/orders/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cancel" }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not cancel this order.");
      await reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not cancel this order.");
    } finally {
      setBusy(false);
    }
  }

  function reorder() {
    const order = data?.order;
    if (!order?.vendors?.slug || !order.order_items.length) {
      setError("This order can’t be added again. Browse the shop to check its current menu.");
      return;
    }
    cart.clear();
    for (const item of order.order_items) {
      const optionSnapshot = item.options_snapshot ?? [];
      cart.add({
        productId: item.product_id,
        vendorId: order.vendor_id,
        vendorSlug: order.vendors.slug,
        vendorName: order.vendors.business_name,
        name: item.name_snapshot,
        priceCents: item.unit_price_cents,
        qty: item.quantity,
        optionIds: optionSnapshot.flatMap((group) => group.options.flatMap((option) => option.option_id ? [option.option_id] : [])),
        optionSnapshot,
      });
    }
    router.push("/cart");
  }

  if (error && !data) {
    const accountMismatch = error.includes("not linked to the account");
    const needsSignIn = error.toLowerCase().includes("guest session") || error.toLowerCase().includes("sign in") || error.toLowerCase().includes("session changed");
    return <div className="customer-app cm-order-detail-page"><CustomerHeader /><main className="cm-page">
      <CustomerPageBack href="/orders" label="Orders" />
      <p className="cm-form-error" role="alert">{error}</p>
      {accountMismatch && <p className="cm-settings-note">Order details are private to the account that placed this order. Sign in with the same Google or WhatsApp account used at checkout.</p>}
      {needsSignIn && <p className="cm-settings-note">This page won’t switch you to a guest session. Sign in to your saved customer account to continue.</p>}
      {!accountMismatch && !needsSignIn && <p className="cm-settings-note">The order could not be loaded. Your account has not been changed; try again shortly.</p>}
      <Link className="cm-button cm-button--secondary w-full" href="/account/sign-in?preserve=guest">{accountMismatch ? "Sign in with another account" : "Sign in or recover account"}</Link>
    </main></div>;
  }
  if (!data) return <div className="customer-app cm-order-detail-page"><CustomerHeader /><main className="cm-page"><CustomerPageBack href="/orders" label="Orders" /><OrderDetailLoadingSkeleton /></main></div>;

  const order = data.order;
  const steps = customerOrderSteps(order.fulfilment);
  const step = customerOrderStep(order);
  const statusTitle = customerOrderStatusLabel(order);
  const active = ["pending_payment", "awaiting_vendor", "preparing", "ready", "picked_up", "out_for_delivery"].includes(order.status);
  const terminal = ["delivered", "collected", "cancelled"].includes(order.status);
  const showTracking = !["cancelled", "declined", "expired", "refunded", "no_show"].includes(order.status);
  const labels = [
    "We sent your order to the shop.",
    "The shop is preparing your food.",
    order.fulfilment === "collection" ? "Your order is ready to collect." : "Your order is ready for driver pickup.",
    "Your driver has picked up your order.",
    "Your driver is heading to you.",
    "Your order has been delivered.",
  ];
  const manual = ["cash_delivery", "card_delivery", "cash_collection", "card_collection"].includes(order.payment_option);
  const paymentLabel = order.payment_option === "cash_delivery"
    ? "Cash on delivery"
    : order.payment_option === "card_delivery"
      ? "Card on delivery"
      : order.payment_option === "cash_collection"
        ? "Cash in store"
        : order.payment_option === "card_collection"
          ? "Card in store"
          : order.payment_method === "eft"
            ? "Instant EFT"
            : order.payment_method === "cash"
              ? "Cash"
              : "Card";
  const subtotal = order.subtotal_cents;
  const serviceFee = data.group?.service_fee_cents ?? 0;
  const total = subtotal - order.discount_cents + order.delivery_fee_cents + serviceFee;

  return <div className="customer-app cm-order-detail-page">
    <CustomerHeader />
    <main className="cm-page">
      <CustomerPageBack href="/orders" label="Your orders" />
      <div className="cm-order-detail-heading">
        <div><h1>{order.vendors?.business_name ?? "Your order"}</h1><small>Order #{order.number} · {new Intl.DateTimeFormat("en-ZA", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(order.created_at))}</small></div>
        <strong>{zar(order.total_cents)}</strong>
      </div>
      <section className={`cm-order-hero ${["cancelled", "declined", "expired", "refunded", "no_show"].includes(order.status) ? "is-cancelled" : ""}`}>
        <p>ORDER #{order.number}</p><h2>{statusTitle}</h2>
        {order.status === "preparing" && order.ready_eta && <span>Ready around {new Intl.DateTimeFormat("en-ZA", { hour: "2-digit", minute: "2-digit" }).format(new Date(order.ready_eta))}</span>}
      </section>
      {showTracking && <section className="cm-order-section cm-order-tracking">
        <div className="cm-order-progress" aria-label={`Order progress: ${statusTitle}`}>{steps.map((label, index) => <i key={label} className={index <= step ? "is-done" : ""} />)}</div>
        <div className="cm-order-timeline">{steps.map((label, index) => <div key={label} className={index < step || order.status === "delivered" || order.status === "collected" ? "is-done" : index === step ? "is-current" : ""}>
          <i aria-hidden>{index < step || order.status === "delivered" || order.status === "collected" ? "✓" : ""}</i>
          <span>{label}{index === step && active && <small>{labels[index]}</small>}</span>
        </div>)}</div>
      </section>}
      {["ready", "picked_up", "out_for_delivery"].includes(order.status) && data.pin && <section className="cm-dropoff-pin"><p>{order.fulfilment === "collection" ? "SHOW THIS COLLECTION CODE TO THE SHOP" : "DROP-OFF PIN"}</p><strong>{data.pin.slice(0, 3)} {data.pin.slice(3)}</strong><small>{order.fulfilment === "collection" ? "Show this code when you collect your order." : "Give this code to your driver only when your food arrives."}</small></section>}
      {order.fulfilment === "collection" && data.collectionLocation?.landmark_note && <p className="cm-order-note">Pickup: {data.collectionLocation.landmark_note}</p>}

      <section className="cm-order-section">
        <h2>Your items</h2>
        {order.order_items.map((item, index) => <div key={`${item.name_snapshot}-${index}`} className="cm-order-line">
          <span><b>{item.quantity} × {item.name_snapshot}</b>{optionSummary(item.options_snapshot ?? []) && <small>{optionSummary(item.options_snapshot ?? [])}</small>}<small>{zar(item.unit_price_cents)} each</small></span><strong>{zar(item.line_total_cents)}</strong>
        </div>)}
      </section>
      <section className="cm-order-section">
        <h2>Receipt</h2>
        <div className="cm-summary-row"><span>Subtotal</span><strong>{zar(subtotal)}</strong></div>
        {order.discount_cents > 0 && <div className="cm-summary-row cm-summary-row--saving"><span>Promotions</span><strong>−{zar(order.discount_cents)}</strong></div>}
        <div className="cm-summary-row"><span>Delivery fee</span><strong>{order.delivery_fee_cents ? zar(order.delivery_fee_cents) : "Free"}</strong></div>
        <div className="cm-summary-row"><span>Service fee</span><strong>{zar(serviceFee)}</strong></div>
        <div className="cm-summary-row cm-summary-total"><span>Total</span><strong>{zar(total)}</strong></div>
      </section>
      <section className="cm-order-section">
        <h2>Order details</h2>
        <dl className="cm-order-details">
          {order.fulfilment === "delivery" && <><div><dt>Delivery address</dt><dd>{order.delivery_landmark || "Address saved with this order"}</dd></div>{order.delivery_note && <div><dt>Note for the driver</dt><dd>{order.delivery_note}</dd></div>}</>}
          <div><dt>Fulfilment</dt><dd>{order.fulfilment === "collection" ? "Collection" : "Delivery"}</dd></div>
          <div><dt>Payment</dt><dd>{paymentLabel} · {manual ? order.payment_status.replaceAll("_", " ") : data.group?.payment_status ?? "pending"}</dd></div>
          <div><dt>Order number</dt><dd>#{order.number}</dd></div>
        </dl>
      </section>
      {order.cancel_reason && <p className="cm-cart-warning">{order.cancel_reason}</p>}
      {error && <p className="cm-form-error" role="alert">{error}</p>}
      {active && ["pending_payment", "awaiting_vendor"].includes(order.status) && <button className="cm-button cm-button--secondary w-full" aria-busy={busy} disabled={busy} onClick={() => void cancel()}>{busy ? "Cancelling…" : "Cancel order"}</button>}
      {terminal && order.status !== "cancelled" && <button className="cm-button w-full cm-order-reorder" onClick={reorder}>Reorder</button>}
      {supportStatus?.eligible && <Link className="cm-button cm-button--secondary w-full cm-order-help" href={supportStatus.existingTicket ? `/account/help/${supportStatus.existingTicket.id}` : `/orders/${id}/help`}>
        {supportStatus.existingTicket ? `View your request (T-${supportStatus.existingTicket.number})` : "Help with this order"}
      </Link>}
      <PushSubscribe />
      <Link href="/orders" className="cm-link-button cm-order-return">All my orders</Link>
    </main>
  </div>;
}
