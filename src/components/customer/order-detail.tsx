"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { zar } from "@/lib/money";
import { displayProductName } from "@/lib/product-display";
import { useCart } from "./cart-store";
import { PushSubscribe } from "./push-subscribe";
import { CustomerHeader, CustomerPageBack } from "./customer-header";
import { Loader } from "@/components/ui/loader";
import { optionSummary, type OptionSnapshot } from "@/lib/product-options";
import { requireSavedCustomerSession } from "@/lib/customer-session";
import { useRealtimeRow } from "@/lib/realtime/useRealtimeRow";
import { usePolling } from "@/lib/polling/usePolling";
import { customerOrderStep, customerOrderStatusLabel, customerOrderSteps } from "@/lib/customer-order-status";
import { OrderPinCard, OrderThumb } from "./order-ui";
import { OrdersBottomDock } from "./orders-bottom-dock";
import { ReviewOrderForm } from "./review-order-form";
import { formatOrderNumber } from "@/lib/order-number";

type OrderLine = { product_id: string; name_snapshot: string; quantity: number; unit_price_cents: number; line_total_cents: number; options_snapshot: OptionSnapshot[]; image_url?: string | null };
type Order = {
  id: string;
  number: number;
  service_number?: string | null;
  status: string;
  fulfilment: string;
  is_demo: boolean;
  total_cents: number;
  payment_method: string;
  payment_option: string;
  payment_status: string;
  subtotal_cents: number;
  discount_cents: number;
  delivery_fee_cents: number;
  tip_amount?: number | null;
  delivery_landmark: string | null;
  delivery_note: string | null;
  contact_name: string;
  created_at: string;
  ready_eta: string | null;
  scheduled_delivery_at: string | null;
  driver_arrived_at: string | null;
  cancel_reason: string | null;
  vendor_id: string;
  vendors?: { business_name: string; slug: string; department?: string | null } | null;
  order_items: OrderLine[];
};
type Details = {
  order: Order;
  group: { service_fee_cents: number; payment_method: string; payment_status: string } | null;
  pin: string | null;
  collectionLocation: { landmark_note: string | null } | null;
  statusEvents: { to_status: string; created_at: string }[];
  review: {
    rating: number;
    body: string;
    tags: string[];
    photos: string[];
    items: { product_id: string; rating: number; body: string }[];
  } | null;
};
type SupportStatus = { eligible: boolean; existingTicket: { id: string; number: number } | null };

function formatOrderTime(value: string) {
  return new Intl.DateTimeFormat("en-ZA", { hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

function formatOrderDate(value: string) {
  return new Intl.DateTimeFormat("en-ZA", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

export function OrderDetail({ id }: { id: string }) {
  const [data, setData] = useState<Details | null>(null);
  const [supportStatus, setSupportStatus] = useState<SupportStatus | null>(null);
  const [error, setError] = useState("");
  const [sessionReady, setSessionReady] = useState(false);
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewRating, setReviewRating] = useState<number | undefined>();
  const cart = useCart();
  const router = useRouter();
  const reload = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch(`/api/orders/${id}`, { cache: "no-store", signal });
      const body = await response.json() as Details & { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not load this order.");
      if (signal?.aborted) return;
      setData(body);
      setError("");
    } catch (reason) {
      if (signal?.aborted) return;
      setError(reason instanceof Error ? reason.message : "Could not load this order.");
    }
  }, [id]);
  useRealtimeRow({
    table: "orders",
    filter: customerId ? `customer_id=eq.${customerId}` : undefined,
    onChange: () => { void reload(); },
    enabled: sessionReady && Boolean(customerId),
  });
  usePolling(
    reload,
    3_000,
    sessionReady && Boolean(customerId) && !["delivered", "collected", "declined", "cancelled", "expired", "refunded", "no_show"].includes(data?.order.status ?? ""),
    false,
  );

  useEffect(() => {
    let active = true;
    void requireSavedCustomerSession().then((userId) => {
      if (active) {
        setCustomerId(userId);
        setSessionReady(true);
      }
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
      setError("This order can’t be added again. Visit the shop to check its current menu.");
      return;
    }
    cart.clear();
    for (const item of order.order_items) {
      const optionSnapshot = item.options_snapshot ?? [];
      cart.add({
        productId: item.product_id,
        vendorId: order.vendor_id,
        vendorSlug: order.vendors.slug,
        vendorName: order.vendors.department === "shop" ? "Shop" : order.vendors.business_name,
        name: displayProductName(item.name_snapshot),
        priceCents: item.unit_price_cents,
        qty: item.quantity,
        image: item.image_url ?? null,
        ...(order.vendors.department === "shop" ? { department: "shop" } : {}),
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
  if (!data) return <div className="customer-app cm-order-detail-page"><CustomerHeader /><main className="cm-page"><CustomerPageBack href="/orders" label="Orders" /><Loader size={88} label="Loading order details…" className="fm-loader--block" /></main></div>;

  const order = data.order;
  const featuredItem = order.order_items.find((item) => item.image_url) ?? order.order_items[0];
  const steps = customerOrderSteps(order.fulfilment);
  const step = customerOrderStep(order);
  const driverOutside = order.status === "out_for_delivery" && Boolean(order.driver_arrived_at);
  const statusTitle = driverOutside ? "Your driver is outside" : customerOrderStatusLabel(order);
  const active = ["pending_payment", "confirmed", "scheduled", "awaiting_vendor", "preparing", "ready", "picked_up", "out_for_delivery"].includes(order.status);
  const done = order.status === "delivered" || order.status === "collected";
  const collection = order.fulfilment === "collection";
  const canRate = done && !order.is_demo;
  const showTracking = !["cancelled", "declined", "expired", "refunded", "no_show"].includes(order.status);
  const isUnifiedShopOrder = order.vendors?.department === "shop";
  const scheduledMessage = isUnifiedShopOrder
    ? "Paid and reserved; your order will be released when delivery hours begin."
    : "Paid and reserved; the shop will be notified when it opens.";
  const preparationMessage = isUnifiedShopOrder ? "Your order is being prepared." : "The shop is preparing your food.";
  const trackingMessages = collection
    ? [order.status === "scheduled" ? scheduledMessage : "Your order was received.", preparationMessage, "Your order is ready to collect.", "Your order was collected."]
    : [order.status === "scheduled" ? scheduledMessage : "Your order was received.", preparationMessage, "Your order is ready for driver pickup.", "Your driver has picked up your order.", driverOutside ? "Your driver has arrived outside. Please meet them now." : "Your driver is heading to you.", "Your order has been delivered."];
  const eventStatuses = collection
    ? [[], ["awaiting_vendor", "preparing"], ["ready"], ["collected"]]
    : [[], ["awaiting_vendor", "preparing"], ["ready"], ["picked_up"], ["out_for_delivery"], ["delivered"]];
  const stepTime = (index: number) => {
    if (index === 0) return formatOrderTime(order.created_at);
    if (index === 4 && driverOutside && order.driver_arrived_at) return formatOrderTime(order.driver_arrived_at);
    const event = data.statusEvents.find((item) => eventStatuses[index]?.includes(item.to_status));
    return event ? formatOrderTime(event.created_at) : "–";
  };
  const completedTime = data.statusEvents.find((item) => item.to_status === order.status)?.created_at;
  const manual = ["cash_delivery", "card_delivery", "cash_collection", "card_collection"].includes(order.payment_option);
  const paymentLabel = order.payment_option === "cash_delivery"
    ? "COD"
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
  const orderSourceLabel = order.vendors?.department === "shop" ? "Your order" : order.vendors?.business_name ?? "Local shop";
  const tick = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 5 5 9-10" /></svg>;
  return <div className="customer-app cm-order-detail-page cm-odpage">
    <CustomerHeader />
    <main className="cm-page">
      <section className={`cm-od-hero${done ? " is-delivered" : ""}${!showTracking ? " is-cancelled" : ""}`}>
        <div className="cm-od-nav">
          <Link className="cm-od-back" href="/orders" aria-label="Back to orders"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7" /></svg></Link>
          {supportStatus?.eligible && <Link className="cm-od-help" href={supportStatus.existingTicket ? `/account/help/${supportStatus.existingTicket.id}` : `/orders/${id}/help`}>Help</Link>}
        </div>
        <span className="cm-od-food">
          {featuredItem?.image_url
            ? <Image src={featuredItem.image_url} alt={displayProductName(featuredItem.name_snapshot)} width={500} height={300} unoptimized />
            : <OrderThumb name={featuredItem?.name_snapshot} />}
        </span>
        <h1>{done
          ? <>{order.status === "collected" ? "Collected" : "Delivered"}<small>at {completedTime ? formatOrderTime(completedTime) : formatOrderTime(order.created_at)}</small></>
          : statusTitle}</h1>
        <p>Order #{formatOrderNumber(order)} · Placed {formatOrderDate(order.created_at)}</p>
        {order.status === "scheduled" && order.scheduled_delivery_at && <span className="cm-od-eta">Estimated delivery from {formatOrderTime(order.scheduled_delivery_at)}</span>}
        {order.status === "preparing" && order.ready_eta && <span className="cm-od-eta">Ready around {formatOrderTime(order.ready_eta)}</span>}
      </section>

      <section className="cm-od cm-od-tracking">
        {showTracking && <>
          <div className="cm-prog" aria-label={`Order progress: ${statusTitle}`}>{steps.map((label, index) => <i key={label} className={index < step || done ? "d" : index === step ? "now" : ""} />)}</div>
          <details className="cm-od-timeline" open>
            <summary><span>{statusTitle}</span><strong>Show / hide</strong></summary>
            <ol>{steps.map((label, index) => <li key={label} className={index < step || done ? "is-done" : index === step ? "is-current" : "is-todo"}>
              <i aria-hidden>{index < step || done ? tick : null}</i>
              <span>{label}{index === step && active && <small>{trackingMessages[index]}</small>}</span>
              <time>{stepTime(index)}</time>
            </li>)}</ol>
          </details>
        </>}
        {!showTracking && <div className={`cm-od-status is-cancelled`}>{statusTitle}</div>}
      </section>
      {showTracking && ["ready", "picked_up", "out_for_delivery"].includes(order.status) && data.pin && <section className="cm-od cm-od-pin"><OrderPinCard pin={data.pin} collection={collection} /></section>}

      {collection && data.collectionLocation?.landmark_note && <p className="cm-order-note">Pickup: {data.collectionLocation.landmark_note}</p>}

      {canRate && <section className="cm-od cm-od-review">
        <div className="cm-od-review-heading">
          <div><h2>{data.review ? "Your review" : "How was your food?"}</h2>{!isUnifiedShopOrder && <p>{orderSourceLabel}</p>}</div>
          {data.review && <span aria-label={`${data.review.rating} out of 5 stars`}>{"★".repeat(data.review.rating)}{"☆".repeat(5 - data.review.rating)}</span>}
        </div>
        {data.review
          ? <>
            {data.review.tags.length > 0 && <div className="cm-od-review-tags">{data.review.tags.map((tag) => <span key={tag}>{tag}</span>)}</div>}
            {data.review.body && <blockquote>“{data.review.body}”</blockquote>}
            {data.review.photos.length > 0 && <div className="cm-od-review-photos">{data.review.photos.map((url, index) => <Image key={url} src={url} alt={`Your review photo ${index + 1}`} width={72} height={72} unoptimized />)}</div>}
            {data.review.items.map((itemReview) => {
              const item = order.order_items.find((line) => line.product_id === itemReview.product_id);
              if (!item || (!itemReview.rating && !itemReview.body)) return null;
              return <p className="cm-od-item-review" key={itemReview.product_id}><b>{displayProductName(item.name_snapshot)}</b>{itemReview.rating ? ` · ★ ${itemReview.rating}` : ""}{itemReview.body && <><br />{itemReview.body}</>}</p>;
            })}
            <button className="cm-od-edit-review" type="button" onClick={() => setReviewOpen(true)}>Edit review</button>
          </>
          : <>
            <div className="cm-od-quick-rating" aria-label="Choose a rating">
              {[1, 2, 3, 4, 5].map((value) => <button key={value} type="button" onClick={() => { setReviewRating(value); setReviewOpen(true); }} aria-label={`Rate ${value} ${value === 1 ? "star" : "stars"}`}>★</button>)}
            </div>
            <button className="cm-od-rate-link" type="button" onClick={() => { setReviewRating(undefined); setReviewOpen(true); }}>★ Rate order</button>
          </>}
      </section>}

      <section className="cm-od cm-od-items">
        {order.vendors?.slug && order.vendors.department !== "shop"
          ? <Link className="cm-od-store" href={`/v/${order.vendors.slug}`}><span className="cm-od-store-icon" aria-hidden>⌂</span><span><b>{order.vendors.business_name}</b><small>View store</small></span><span aria-hidden>›</span></Link>
          : <div className="cm-od-store"><span className="cm-od-store-icon" aria-hidden>⌂</span><span><b>{orderSourceLabel}</b><small>{isUnifiedShopOrder ? "Order details" : "Store"}</small></span></div>}
        <h2>Your items</h2>
        {order.order_items.map((item, index) => <div key={`${item.name_snapshot}-${index}`} className="cm-od-i">
          <span className="cm-od-qty">{item.quantity}</span>
          <div><b>{displayProductName(item.name_snapshot)}</b>{optionSummary(item.options_snapshot ?? []) && <small>{optionSummary(item.options_snapshot ?? [])}</small>}<small>{zar(item.unit_price_cents)} each</small></div>
          <span>{zar(item.line_total_cents)}</span>
        </div>)}
      </section>

      <section className="cm-od cm-od-receipt">
        <h3>Receipt</h3>
        <div className="cm-summary-row"><span>Subtotal</span><strong>{zar(subtotal)}</strong></div>
        {order.discount_cents > 0 && <div className="cm-summary-row cm-summary-row--saving"><span>Promo</span><strong>−{zar(order.discount_cents)}</strong></div>}
        <div className="cm-summary-row"><span>{collection ? "Collection" : "Delivery fee"}</span><strong>{order.delivery_fee_cents ? zar(order.delivery_fee_cents) : "Free"}</strong></div>
        <div className="cm-summary-row"><span>Service fee</span><strong>{zar(serviceFee)}</strong></div>
        {order.tip_amount ? <div className="cm-summary-row"><span>Driver tip</span><strong>{zar(Math.round(order.tip_amount * 100))}</strong></div> : null}
        <div className="cm-summary-row cm-summary-total"><span>Total</span><strong>{zar(total)}</strong></div>
      </section>

      <section className="cm-od cm-od-details">
        <div className="cm-od-section-heading"><h3>Order details</h3><span>#{formatOrderNumber(order)}</span></div>
        <dl className="cm-od-kv">
          {!collection && <><div><dt>Delivery address</dt><dd>{order.delivery_landmark || "Address saved with this order"}</dd></div>{order.delivery_note && <div><dt>Driver note</dt><dd>{order.delivery_note}</dd></div>}</>}
          <div><dt>Fulfilment</dt><dd>{collection ? "Collection" : "Delivery"}</dd></div>
          <div><dt>Payment</dt><dd><b>{paymentLabel}</b><small>{manual ? order.payment_status.replaceAll("_", " ") : data.group?.payment_status ?? "pending"}</small></dd></div>
          <div><dt>Placed</dt><dd>{new Intl.DateTimeFormat("en-ZA", { dateStyle: "medium", timeStyle: "short" }).format(new Date(order.created_at))}</dd></div>
        </dl>
      </section>

      {order.cancel_reason && <p className="cm-cart-warning">{order.cancel_reason}</p>}
      {error && <p className="cm-form-error" role="alert">{error}</p>}
      <div className="cm-od-act">
        {active && ["pending_payment", "confirmed", "scheduled", "awaiting_vendor"].includes(order.status) && <button className="cm-button cm-button--secondary" aria-busy={busy} disabled={busy} onClick={() => void cancel()}>{busy ? "Cancelling…" : "Cancel order"}</button>}
        {supportStatus?.eligible && <Link className="cm-button cm-button--secondary" href={supportStatus.existingTicket ? `/account/help/${supportStatus.existingTicket.id}` : `/orders/${id}/help`}>
          {supportStatus.existingTicket ? `View your request (T-${supportStatus.existingTicket.number})` : "Get help with this order"}
        </Link>}
      </div>
      <PushSubscribe appearance="order-switch" />
    </main>
    <OrdersBottomDock onReorder={done ? reorder : undefined} />
    {reviewOpen && <ReviewOrderForm orderId={id} initialRating={reviewRating} onClose={() => setReviewOpen(false)} onSaved={() => void reload()} />}
  </div>;
}
