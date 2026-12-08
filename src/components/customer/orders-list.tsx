"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { zar } from "@/lib/money";
import { useCart } from "./cart-store";
import { CustomerHeader } from "./customer-header";
import { optionSummary, type OptionSnapshot } from "@/lib/product-options";
import { ensureCustomerSession } from "@/lib/customer-session";
import { useRealtimeRefresh } from "@/lib/realtime/use-realtime-refresh";

type Order = {
  id: string;
  number: number;
  status: string;
  fulfilment: string;
  total_cents: number;
  created_at: string;
  ready_eta: string | null;
  vendor_id: string;
  vendors?: { business_name: string; slug: string } | null;
  order_items: { product_id: string; name_snapshot: string; quantity: number; unit_price_cents: number; options_snapshot: OptionSnapshot[] }[];
};

const STEPS = ["Order placed", "Being prepared", "On the way", "Delivered"];

function stepFor(order: Order) {
  if (order.status === "preparing") return 1;
  if (order.status === "ready") return order.fulfilment === "collection" ? 1 : 2;
  if (["picked_up", "out_for_delivery"].includes(order.status)) return 2;
  if (["delivered", "collected"].includes(order.status)) return 3;
  return 0;
}

function statusLabel(order: Order) {
  if (order.status === "awaiting_vendor") return "Waiting for the shop to accept";
  if (order.status === "pending_payment") return "Payment required";
  if (order.status === "ready" && order.fulfilment === "collection") return "Ready for collection";
  if (order.status === "collected") return "Collected";
  if (order.status === "cancelled") return "Cancelled";
  return STEPS[stepFor(order)];
}

function orderDate(value: string) {
  return new Intl.DateTimeFormat("en-ZA", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

export function OrdersList() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [sessionReady, setSessionReady] = useState(false);
  const [accountRequired, setAccountRequired] = useState(false);
  const cart = useCart();
  const router = useRouter();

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
    void ensureCustomerSession().then(() => {
      if (active) setSessionReady(true);
    }).catch((reason: unknown) => {
      if (active) {
        setError(reason instanceof Error ? reason.message : "Could not load orders.");
        setLoaded(true);
      }
    });
    return () => { active = false; };
  }, []);

  useRealtimeRefresh({ channelName: "customer-orders-list", table: "orders", onChange: reload, enabled: sessionReady });

  useEffect(() => {
    if (!sessionReady) return;
    void reload();
    const timer = window.setInterval(() => void reload(), 60_000);
    return () => window.clearInterval(timer);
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
      {message && <p className="cm-form-error" role="status">{message}</p>}
      {accountRequired ? <section className="cm-empty-state"><span className="cm-empty-icon" aria-hidden>🔐</span><h2>Sign in to see your orders</h2>
        <p>Orders are hidden while you’re browsing as a guest. Link Google to this guest account to keep its order history, or sign in to your saved account.</p>
        <Link className="cm-button" href="/account/sign-in?preserve=guest">Sign in or save account</Link>
      </section> : error ? <section className="cm-empty-state" role="alert"><h2>We couldn’t load your orders</h2><p>{error}</p><button className="cm-button" type="button" onClick={() => window.location.reload()}>Try again</button></section>
        : !loaded ? <div className="cm-order-skeleton" aria-label="Loading orders" /> : orders.length ? <div className="cm-orders-list">
        {orders.map((order) => {
          const currentStep = stepFor(order);
          const items = order.order_items.map((item) => `${item.quantity} × ${item.name_snapshot}${optionSummary(item.options_snapshot ?? []) ? ` (${optionSummary(item.options_snapshot ?? [])})` : ""}`).join(", ");
          return <article key={order.id} className="cm-order-card">
            <Link href={`/orders/${order.id}`} className="cm-order-main">
              <span className="cm-order-heading">
                <span><strong>{order.vendors?.business_name ?? "Local shop"}</strong><small>Order #{order.number} · {orderDate(order.created_at)}</small></span>
                <span className="cm-order-card-total">{zar(order.total_cents)} <span aria-hidden>›</span></span>
              </span>
              <p className="cm-order-items">{items || "Order details"}</p>
              {order.status !== "cancelled" && <span className="cm-order-progress" aria-label={`Order progress: ${statusLabel(order)}`}>
                {STEPS.map((step, index) => <i key={step} className={index <= currentStep ? "is-done" : ""} />)}
              </span>}
              <span className={`cm-order-status ${order.status === "cancelled" ? "is-cancelled" : ""}`}>{statusLabel(order)}
                {order.status === "preparing" && order.ready_eta && <small> · Ready around {new Intl.DateTimeFormat("en-ZA", { hour: "2-digit", minute: "2-digit" }).format(new Date(order.ready_eta))}</small>}
              </span>
            </Link>
            {order.status !== "cancelled" && <div className="cm-order-actions">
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
