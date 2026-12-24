"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type KeyboardEvent, type MouseEvent } from "react";
import { useRouter } from "next/navigation";
import { zar } from "@/lib/money";
import { displayProductName } from "@/lib/product-display";
import { useCart } from "./cart-store";
import { Loader } from "@/components/ui/loader";
import { OrderPinCard, OrderThumb } from "./order-ui";
import { optionSummary } from "@/lib/product-options";
import { requireSavedCustomerSession } from "@/lib/customer-session";
import { getCustomerOrderSnapshot, setCustomerOrderSnapshot, type CustomerOrder } from "@/lib/customer-order-cache";
import { useRealtimeRow } from "@/lib/realtime/useRealtimeRow";
import { usePolling } from "@/lib/polling/usePolling";
import { shouldWaitForPaidOrder } from "@/lib/paid-order-confirmation";
import { customerOrderStep, customerOrderStatusLabel, customerOrderSteps } from "@/lib/customer-order-status";
import { OrdersBottomDock } from "./orders-bottom-dock";
import { ReviewOrderForm } from "./review-order-form";
import { formatOrderNumber } from "@/lib/order-number";

const ACTIVE = ["pending_payment", "confirmed", "scheduled", "awaiting_vendor", "preparing", "ready", "picked_up", "out_for_delivery"];
const PIN_STATUSES = ["ready", "picked_up", "out_for_delivery"];
function orderDate(value: string) {
  return new Intl.DateTimeFormat("en-ZA", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

function activeHeading(order: CustomerOrder) {
  const shopOrder = order.vendors?.department === "shop";
  if (order.status === "pending_payment") return "Complete your payment";
  if (order.status === "confirmed") return "Your order is confirmed";
  if (order.status === "scheduled") return "Your order is scheduled";
  if (order.status === "awaiting_vendor") return "Your order was sent";
  if (order.status === "preparing") return shopOrder ? "Your shopping has started" : "Your food is being prepared";
  if (order.status === "ready") return order.fulfilment === "collection" ? "Ready to collect" : "Ready for pickup";
  if (order.status === "picked_up") return "Your order is on its way";
  return "Your driver is heading to you";
}

function orderSourceLabel(order: CustomerOrder) {
  return order.vendors?.department === "shop" ? "Your order" : order.vendors?.business_name ?? "Local shop";
}

function summary(order: CustomerOrder) {
  return order.order_items.map((item) => {
    const opts = optionSummary(item.options_snapshot ?? []);
    return `${item.quantity} × ${displayProductName(item.name_snapshot)}${opts ? ` (${opts})` : ""}`;
  }).join(", ");
}

function itemCount(order: CustomerOrder) {
  return order.order_items.reduce((count, item) => count + item.quantity, 0);
}

export function OrdersList({ paymentComplete = false, paidGroupId }: { paymentComplete?: boolean; paidGroupId?: string }) {
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [pins, setPins] = useState<Record<string, string>>({});
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [sessionReady, setSessionReady] = useState(false);
  const [accountRequired, setAccountRequired] = useState(false);
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [hasSnapshot, setHasSnapshot] = useState(false);
  const [filter, setFilter] = useState<"all" | "live" | "past">("all");
  const [reviewOrderId, setReviewOrderId] = useState<string | null>(null);
  const [paymentConfirmation, setPaymentConfirmation] = useState<"checking" | "delayed" | "failed" | "refunded" | null>(paidGroupId ? "checking" : null);
  const [paymentCheckError, setPaymentCheckError] = useState<string | null>(null);
  const [paymentCheckAttempt, setPaymentCheckAttempt] = useState(0);
  const cart = useCart();
  const router = useRouter();

  useEffect(() => {
    if (paymentComplete && cart.lines.length) cart.clear();
  }, [cart, paymentComplete]);

  const reload = useCallback(async (signal?: AbortSignal) => {
    if (!customerId || signal?.aborted) return;
    try {
      const response = await fetch("/api/orders", { cache: "no-store", signal });
      const body = await response.json() as { orders?: CustomerOrder[]; error?: string; accountRequired?: boolean };
      if (!response.ok) throw new Error(body.error ?? "Could not load orders.");
      if (signal?.aborted) return;
      const snapshot = { orders: body.orders ?? [], accountRequired: Boolean(body.accountRequired) };
      setCustomerOrderSnapshot(customerId, snapshot);
      setOrders(snapshot.orders);
      setAccountRequired(snapshot.accountRequired);
      setHasSnapshot(true);
      setError("");
    } catch (reason) {
      if (signal?.aborted) return;
      setError(reason instanceof Error ? reason.message : "Could not load orders.");
    } finally {
      if (!signal?.aborted) setLoaded(true);
    }
  }, [customerId]);

  useEffect(() => {
    let active = true;
    void requireSavedCustomerSession().then((userId) => {
      if (active) {
        setCustomerId(userId);
        const snapshot = getCustomerOrderSnapshot(userId);
        if (snapshot) {
          setOrders(snapshot.orders);
          setAccountRequired(snapshot.accountRequired);
          setHasSnapshot(true);
          setLoaded(true);
        }
        setSessionReady(true);
      }
    }).catch((reason: unknown) => {
      if (active) {
        const sessionMessage = reason instanceof Error ? reason.message : "Could not load orders.";
        if (sessionMessage.toLowerCase().includes("sign in") || sessionMessage.toLowerCase().includes("session changed")) {
          setAccountRequired(true);
          setError("");
        } else {
          setError(sessionMessage);
        }
        setLoaded(true);
      }
    });
    return () => { active = false; };
  }, []);

  const customerOrdersFilter = customerId ? `customer_id=eq.${customerId}` : undefined;
  useRealtimeRow({ table: "orders", filter: customerOrdersFilter, onChange: () => { void reload(); }, enabled: sessionReady && Boolean(customerId) });
  usePolling(reload, 3_000, sessionReady && Boolean(customerId), false);

  useEffect(() => {
    if (!sessionReady) return;
    void reload();
  }, [reload, sessionReady]);

  useEffect(() => {
    if (!paidGroupId) {
      setPaymentConfirmation(null);
      setPaymentCheckError(null);
      return;
    }
    if (!sessionReady || !customerId) return;
    let active = true;
    let timer: number | undefined;
    const deadline = Date.now() + 60_000;

    const checkPaymentOrder = async () => {
      try {
        const response = await fetch(`/api/orders?paidGroupId=${encodeURIComponent(paidGroupId)}`, { cache: "no-store" });
        const body = await response.json() as { orderCreated?: boolean; paymentStatus?: string; error?: string };
        if (!response.ok) throw new Error(body.error ?? "Could not confirm your order.");
        if (!active) return;
        setPaymentCheckError(null);
        if (body.orderCreated) {
          setPaymentConfirmation(null);
          await reload();
          return;
        }
        if (!shouldWaitForPaidOrder(body.paymentStatus ?? "", Boolean(body.orderCreated))) {
          setPaymentConfirmation(body.paymentStatus === "failed" ? "failed" : "refunded");
          return;
        }
      } catch (reason) {
        if (active) setPaymentCheckError(reason instanceof Error ? reason.message : "Could not confirm your order.");
      }

      if (!active) return;
      if (Date.now() >= deadline) {
        setPaymentConfirmation("delayed");
        return;
      }
      timer = window.setTimeout(() => void checkPaymentOrder(), 3000);
    };

    setPaymentConfirmation("checking");
    setPaymentCheckError(null);
    void checkPaymentOrder();
    return () => {
      active = false;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [customerId, paidGroupId, paymentCheckAttempt, reload, sessionReady]);

  // fetch PINs for active orders that have one
  const pinIds = orders.filter((o) => PIN_STATUSES.includes(o.status)).map((o) => o.id).join(",");
  useEffect(() => {
    if (!pinIds) return;
    let active = true;
    for (const id of pinIds.split(",")) {
      fetch(`/api/orders/${id}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((body: { pin?: string | null } | null) => {
          if (active && body?.pin) setPins((current) => ({ ...current, [id]: body.pin as string }));
        }).catch(() => undefined);
    }
    return () => { active = false; };
  }, [pinIds]);

  const { active, past } = useMemo(() => ({
    active: orders.filter((o) => ACTIVE.includes(o.status)),
    past: orders.filter((o) => !ACTIVE.includes(o.status)),
  }), [orders]);

  function reorder(order: CustomerOrder) {
    const slug = order.vendors?.slug;
    if (!slug || !order.order_items.length) {
      setMessage("This order can’t be added again. Visit the shop to check its current menu.");
      return;
    }
    cart.clear();
    for (const item of order.order_items) {
      const optionSnapshot = item.options_snapshot ?? [];
      cart.add({
        productId: item.product_id,
        vendorId: order.vendor_id,
        vendorSlug: slug,
        vendorName: orderSourceLabel(order),
        name: displayProductName(item.name_snapshot),
        priceCents: item.unit_price_cents,
        qty: item.quantity,
        image: item.image_url ?? null,
        ...(order.vendors?.department === "shop" ? { department: "shop" } : {}),
        optionIds: optionSnapshot.flatMap((group) => group.options.flatMap((option) => option.option_id ? [option.option_id] : [])),
        optionSnapshot,
      });
    }
    router.push("/cart");
  }

  const open = (id: string) => router.push(`/orders/${id}`);
  const keyOpen = (id: string) => (event: KeyboardEvent) => { if (event.key === "Enter") open(id); };
  const stop = (fn: () => void) => (event: MouseEvent) => { event.stopPropagation(); fn(); };

  const chev = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>;

  return <div className="customer-app cm-orders-page cm-opage">
    <main className="cm-page">
      <div className="cm-orders-heading"><h1>Your orders</h1></div>
      {paymentConfirmation === "checking" && <p className="fm-snackbar fm-snackbar--info" role="status">Payment received. We’re confirming your order and will show it here automatically.</p>}
      {paymentConfirmation === "delayed" && <p className="fm-snackbar fm-snackbar--info" role="status">
        {paymentCheckError ? `We couldn’t confirm your order yet: ${paymentCheckError}` : "Your payment was received, but the order is taking longer than usual to appear."} Please don’t pay again. <button type="button" onClick={() => setPaymentCheckAttempt((attempt) => attempt + 1)}>Check again</button>
      </p>}
      {paymentConfirmation === "failed" && <p className="fm-snackbar fm-snackbar--info" role="status">The checkout was marked failed, so no order was placed. If you were charged, contact support.</p>}
      {paymentConfirmation === "refunded" && <p className="fm-snackbar fm-snackbar--info" role="status">The payment was refunded, so no order was placed. Check your payment method for the refund.</p>}
      <div className="cm-orders-filters" aria-label="Filter orders">
        {([
          ["all", "All"],
          ["live", "In progress"],
          ["past", "Past"],
        ] as const).map(([value, label]) => <button
          key={value}
          type="button"
          aria-pressed={filter === value}
          onClick={() => setFilter(value)}
        >{label}</button>)}
      </div>
      {message && <p className="fm-snackbar fm-snackbar--info" role="status">{message}</p>}
      {error && hasSnapshot && <p className="fm-snackbar fm-snackbar--info" role="status">Showing saved orders. Could not refresh: {error}</p>}
      {accountRequired ? <section className="cm-empty-state"><span className="cm-empty-icon" aria-hidden>🔐</span><h2>Sign in to see your orders</h2>
        <p>Orders are private to the account that placed them. Sign in with Google or link your WhatsApp number to this guest account to keep its order history.</p>
        <Link className="cm-button" href="/account/sign-in?preserve=guest">Sign in or save account</Link>
      </section> : error && !hasSnapshot ? <section className="cm-empty-state" role="alert"><h2>We couldn’t load your orders</h2><p>{error}</p><button className="cm-button" type="button" onClick={() => window.location.reload()}>Try again</button></section>
        : !loaded ? <Loader size={88} label="Loading your orders…" className="fm-loader--block" /> : orders.length ? <>
        {filter !== "past" && active.length > 0 && <>
          <div className="cm-ord-wrap">
            {active.map((order) => {
              const step = customerOrderStep(order);
              const steps = customerOrderSteps(order.fulfilment);
              const collection = order.fulfilment === "collection";
              const featuredItem = order.order_items.find((item) => item.image_url);
              return <div key={order.id} className="cm-oa" role="link" tabIndex={0} onClick={() => open(order.id)} onKeyDown={keyOpen(order.id)}>
                <span className="cm-oa-arrow" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6" /></svg></span>
                <div className="cm-oa-h">
                  <OrderThumb
                    name={featuredItem?.image_url ? featuredItem.name_snapshot : orderSourceLabel(order)}
                    imageUrl={featuredItem?.image_url ?? (order.vendors?.department === "shop" ? null : order.vendor_logo_url)}
                    className={featuredItem?.image_url ? "cm-oa-product-thumb" : undefined}
                  />
                  <div><b>{orderSourceLabel(order)}</b><small>Order #{formatOrderNumber(order)} · {orderDate(order.created_at)}</small></div>
                  <span className="cm-chv">{chev}</span>
                </div>
                <div className="cm-ostat">{activeHeading(order)}</div>
                {order.status === "scheduled" && order.scheduled_delivery_at && <small>Estimated delivery from {orderDate(order.scheduled_delivery_at)}</small>}
                <div className="cm-prog" aria-label={`Order progress: ${customerOrderStatusLabel(order)}`}>{steps.map((label, k) => <i key={label} className={k < step ? "d" : k === step ? "now" : ""} />)}</div>
                {pins[order.id] && PIN_STATUSES.includes(order.status) && <OrderPinCard pin={pins[order.id]} collection={collection} />}
                <div className="cm-oa-i"><span>{summary(order)}</span><b>{zar(order.total_cents)}</b></div>
              </div>;
            })}
          </div>
        </>}
        {filter !== "live" && past.length > 0 && <>
          <h2 className="cm-osec">Past orders</h2>
          <div className="cm-olist">
            {past.map((order) => {
              const canRate = ["delivered", "collected"].includes(order.status) && !order.is_demo;
              const featuredItem = order.order_items.find((item) => item.image_url) ?? order.order_items[0];
              return <article key={order.id} className="cm-op">
                <OrderThumb name={featuredItem?.name_snapshot} imageUrl={featuredItem?.image_url} />
                <div className="cm-ob">
                  <button className="cm-order-open" type="button" onClick={() => open(order.id)}>
                    <b>{orderSourceLabel(order)}</b>
                    <small>{summary(order) || "Order details"}</small>
                    <small>{zar(order.total_cents)} · {itemCount(order)} {itemCount(order) === 1 ? "item" : "items"}</small>
                    {order.completed_at && <small className="cm-order-done">✓ {order.status === "collected" ? "Collected" : "Delivered"} {orderDate(order.completed_at)}</small>}
                  </button>
                  {["cancelled", "declined", "expired", "refunded", "no_show"].includes(order.status) && <small className="cm-ocancel">{customerOrderStatusLabel(order)}</small>}
                  <div className="cm-op-act">
                    {canRate && <button className="cm-opill cm-opill--light cm-opill--review" type="button" onClick={stop(() => setReviewOrderId(order.id))}>
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4l11-11a2.8 2.8 0 0 0-4-4L4 16v4ZM13.5 6.5l4 4" /></svg>
                      {order.has_review ? `★ ${order.review_rating ?? ""} · Edit` : "Review"}
                    </button>}
                    {order.status !== "cancelled" && <button type="button" className="cm-opill cm-opill--dark" onClick={stop(() => reorder(order))}>Reorder</button>}
                  </div>
                </div>
              </article>;
            })}
          </div>
        </>}
        {filter === "live" && active.length === 0 && <section className="cm-orders-empty"><h2>No orders in progress</h2><p>Your next order update will appear here.</p></section>}
        {filter === "past" && past.length === 0 && <section className="cm-orders-empty"><h2>No past orders yet</h2><p>Completed orders will be saved here.</p></section>}
      </> : <section className="cm-empty-state">
        <span className="cm-empty-icon" aria-hidden>🧾</span><h2>No orders yet</h2>
        <p>When you order from a local shop, it will show up here.</p>
        <Link className="cm-button" href="/order">Shop local food</Link>
      </section>}
    </main>
    <OrdersBottomDock />
    {reviewOrderId && <ReviewOrderForm orderId={reviewOrderId} onClose={() => setReviewOrderId(null)} onSaved={() => void reload()} />}
  </div>;
}