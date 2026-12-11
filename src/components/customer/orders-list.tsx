"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { zar } from "@/lib/money";
import { useCart } from "./cart-store";
import { CustomerHeader } from "./customer-header";
import { OrdersLoadingSkeleton } from "./customer-loading-skeletons";
import { optionSummary, type OptionSnapshot } from "@/lib/product-options";
import { requireSavedCustomerSession } from "@/lib/customer-session";
import { useRealtimeRefresh } from "@/lib/realtime/use-realtime-refresh";
import { customerOrderStep, customerOrderStatusLabel, customerOrderSteps } from "@/lib/customer-order-status";

type Order = {
  id: string;
  number: number;
  status: string;
  fulfilment: string;
  total_cents: number;
  created_at: string;
  ready_eta: string | null;
  vendor_id: string;
  is_demo: boolean;
  has_review: boolean;
  vendors?: { business_name: string; slug: string } | null;
  order_items: { product_id: string; name_snapshot: string; quantity: number; unit_price_cents: number; options_snapshot: OptionSnapshot[] }[];
};

function orderDate(value: string) {
  return new Intl.DateTimeFormat("en-ZA", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

export function OrdersList({ paymentComplete = false }: { paymentComplete?: boolean }) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [sessionReady, setSessionReady] = useState(false);
  const [accountRequired, setAccountRequired] = useState(false);
  const cart = useCart();
  const router = useRouter();

  useEffect(() => {
    if (paymentComplete && cart.lines.length) cart.clear();
  }, [cart, paymentComplete]);

  const reload = useCallback(async () => {
    try {
      const response = await fetch("/api/orders", { cache: "no-store" });
      const body = await response.json() as { orders?: Order[]; error?: string; accountRequired?: boolean };
      if (!response.ok) throw new Error(body.error ?? "Could not load orders.");
      setOrders(body.orders ?? []);
      setAccountRequired(Boolean(body.accountRequired));
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load orders.");
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void requireSavedCustomerSession().then(() => {
      if (active) setSessionReady(true);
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

  useRealtimeRefresh({ channelName: "customer-orders-list", table: "orders", onChange: reload, enabled: sessionReady, pollIntervalMs: 5000 });

  useEffect(() => {
    if (!sessionReady) return;
    void reload();
  }, [reload, sessionReady]);

  function reorder(order: Order) {
    const slug = order.vendors?.slug;
    if (!slug || !order.order_items.length) {
      setMessage("This order can’t be added again. Browse the shop to check its current menu.");
      return;
    }
    cart.clear();
    for (const item of order.order_items) {
      const optionSnapshot = item.options_snapshot ?? [];
      cart.add({
        productId: item.product_id,
        vendorId: order.vendor_id,
        vendorSlug: slug,
        vendorName: order.vendors?.business_name ?? "Local shop",
        name: item.name_snapshot,
        priceCents: item.unit_price_cents,
        qty: item.quantity,
        optionIds: optionSnapshot.flatMap((group) => group.options.flatMap((option) => option.option_id ? [option.option_id] : [])),
        optionSnapshot,
      });
    }
    router.push("/cart");
  }

  return <div className="customer-app cm-orders-page">
    <CustomerHeader />
    <main className="cm-page">
      <div className="cm-page-heading"><h1>Your orders</h1></div>
      {message && <p className="fm-snackbar fm-snackbar--info" role="status">{message}</p>}
      {accountRequired ? <section className="cm-empty-state"><span className="cm-empty-icon" aria-hidden>🔐</span><h2>Sign in to see your orders</h2>
        <p>Orders are private to the account that placed them. Sign in with Google or link your WhatsApp number to this guest account to keep its order history.</p>
        <Link className="cm-button" href="/account/sign-in?preserve=guest">Sign in or save account</Link>
      </section> : error ? <section className="cm-empty-state" role="alert"><h2>We couldn’t load your orders</h2><p>{error}</p><button className="cm-button" type="button" onClick={() => window.location.reload()}>Try again</button></section>
        : !loaded ? <OrdersLoadingSkeleton /> : orders.length ? <div className="cm-orders-list">
        {orders.map((order) => {
          const currentStep = customerOrderStep(order);
          const steps = customerOrderSteps(order.fulfilment);
          const items = order.order_items.map((item) => `${item.quantity} × ${item.name_snapshot}${optionSummary(item.options_snapshot ?? []) ? ` (${optionSummary(item.options_snapshot ?? [])})` : ""}`).join(", ");
          return <article key={order.id} className="cm-order-card">
            <Link href={`/orders/${order.id}`} className="cm-order-main">
              <span className="cm-order-heading">
                <span><strong>{order.vendors?.business_name ?? "Local shop"}</strong><small>Order #{order.number} · {orderDate(order.created_at)}</small></span>
                <span className="cm-order-card-total">{zar(order.total_cents)} <span aria-hidden>›</span></span>
              </span>
              <p className="cm-order-items">{items || "Order details"}</p>
              {!["cancelled", "declined", "expired", "refunded", "no_show"].includes(order.status) && <span className="cm-order-progress" aria-label={`Order progress: ${customerOrderStatusLabel(order)}`}>
                {steps.map((step, index) => <i key={step} className={index <= currentStep ? "is-done" : ""} />)}
              </span>}
              <span className={`cm-order-status ${["cancelled", "declined", "expired", "refunded", "no_show"].includes(order.status) ? "is-cancelled" : ""}`}>{customerOrderStatusLabel(order)}
                {order.status === "preparing" && order.ready_eta && <small> · Ready around {new Intl.DateTimeFormat("en-ZA", { hour: "2-digit", minute: "2-digit" }).format(new Date(order.ready_eta))}</small>}
              </span>
            </Link>
            {order.status !== "cancelled" && <div className="cm-order-actions">
              {["delivered", "collected"].includes(order.status) && !order.is_demo && <Link className="cm-button cm-button--small" href={`/orders/${order.id}/review`}>
                {order.has_review ? "Update review" : "Rate order"}
              </Link>}
              <button type="button" className="cm-button cm-button--secondary cm-button--small" onClick={() => reorder(order)}>Reorder</button>
              <Link className="cm-link-button" href={`/orders/${order.id}`}>Order details</Link>
            </div>}
          </article>;
        })}
      </div> : <section className="cm-empty-state">
        <span className="cm-empty-icon" aria-hidden>🧾</span><h2>No orders yet</h2>
        <p>When you order from a local shop, it will show up here.</p>
        <Link className="cm-button" href="/order">Browse local food</Link>
      </section>}
    </main>
  </div>;
}
