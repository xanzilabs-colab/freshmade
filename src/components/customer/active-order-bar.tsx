"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { useRealtimeRow } from "@/lib/realtime/useRealtimeRow";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { usePolling } from "@/lib/polling/usePolling";
import { formatOrderNumber } from "@/lib/order-number";

type ActiveOrder = {
  id: string;
  number: number;
  service_number?: string | null;
  status: string;
  fulfilment: string;
  ready_eta: string | null;
  scheduled_delivery_at?: string | null;
  vendors?: { business_name: string; department?: string | null } | null;
};

const ACTIVE = new Set(["pending_payment", "confirmed", "scheduled", "awaiting_vendor", "preparing", "ready", "picked_up", "out_for_delivery"]);

function statusLine(order: ActiveOrder) {
  if (order.status === "pending_payment") return "Finish your payment";
  if (order.status === "confirmed") return "Order confirmed";
  if (order.status === "scheduled") return order.scheduled_delivery_at
    ? `Scheduled · delivery from ${new Intl.DateTimeFormat("en-ZA", { timeZone: "Africa/Johannesburg", hour: "2-digit", minute: "2-digit", day: "numeric", month: "short" }).format(new Date(order.scheduled_delivery_at))}`
    : "Scheduled for the next delivery window";
  if (order.status === "awaiting_vendor") return order.vendors?.department === "shop"
    ? "Waiting for your order to be accepted"
    : `Waiting for ${order.vendors?.business_name ?? "the shop"} to accept`;
  if (order.status === "preparing" && order.ready_eta) {
    const minutes = Math.max(1, Math.round((new Date(order.ready_eta).getTime() - Date.now()) / 60_000));
    return `Preparing · ready in about ${minutes} min`;
  }
  if (order.status === "preparing") return "Preparing your order";
  if (order.status === "ready") return order.fulfilment === "collection" ? "Ready for collection" : "Waiting for a driver to collect";
  if (order.status === "picked_up") return "Driver picked up your order";
  if (order.status === "out_for_delivery") return "Driver is on the way";
  return "Order update";
}

export function ActiveOrderBar() {
  const path = usePathname();
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [orders, setOrders] = useState<ActiveOrder[]>([]);
  const [paymentReturn, setPaymentReturn] = useState(false);
  const reload = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch("/api/orders", { cache: "no-store", signal });
      if (!response.ok) return;
      const body = await response.json() as { orders?: ActiveOrder[] };
      if (signal?.aborted) return;
      setOrders((body.orders ?? []).filter((order) => ACTIVE.has(order.status)));
    } catch (error) {
      if (signal?.aborted) return;
      console.error("Could not refresh active orders.", error);
    }
  }, []);
  useRealtimeRow({
    table: "orders",
    filter: customerId ? `customer_id=eq.${customerId}` : undefined,
    onChange: () => { void reload(); },
    enabled: Boolean(customerId),
  });
  usePolling(reload, 5_000, Boolean(customerId), false);

  useEffect(() => {
    let active = true;
    void supabaseBrowser().auth.getSession().then(({ data, error }) => {
      if (error) throw error;
      const user = data.session?.user;
      if (active && user && !user.is_anonymous) setCustomerId(user.id);
    }).catch((error: unknown) => {
      if (active) console.error("Could not load the customer session for order updates.", error);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    setPaymentReturn(path === "/orders" && new URLSearchParams(window.location.search).has("paid"));
  }, [path]);

  useEffect(() => {
    void reload();
    const authRetry = window.setTimeout(() => void reload(), 1500);
    const onFocus = () => { void reload(); };
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearTimeout(authRetry);
      window.removeEventListener("focus", onFocus);
    };
  }, [reload]);

  if (path === "/checkout" || path.startsWith("/dev/") || paymentReturn || !orders.length) return null;
  const top = orders[0];
  if (orders.length === 1 && path === `/orders/${top.id}`) return null;
  const href = orders.length === 1 ? `/orders/${top.id}` : "/orders";
  const orderSourceLabel = top.vendors?.department === "shop" ? `Order #${formatOrderNumber(top)}` : top.vendors?.business_name ?? `Order #${formatOrderNumber(top)}`;
  const isOutForDelivery = top.status === "out_for_delivery";
  return <Link href={href} className={`cm-active-order${isOutForDelivery ? " cm-active-order--delivery" : ""}`}>
    <span className="cm-active-order-icon" aria-hidden>🛵</span>
    {isOutForDelivery
      ? <span className="cm-active-order-delivery-label">{orders.length === 1 ? orderSourceLabel : `${orders.length} active orders`} · {statusLine(top)}</span>
      : <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold">{orders.length === 1 ? orderSourceLabel : `${orders.length} active orders`}</span>
        <span className="block truncate text-xs opacity-90">{statusLine(top)}</span>
      </span>}
    {!isOutForDelivery && top.status === "ready" && <span className="cm-active-order-badge">Code ready</span>}
    <span aria-hidden="true">›</span>
  </Link>;
}
