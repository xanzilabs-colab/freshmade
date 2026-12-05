"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

type ActiveOrder = {
  id: string;
  number: number;
  status: string;
  fulfilment: string;
  ready_eta: string | null;
  vendors?: { business_name: string } | null;
};

const ACTIVE = new Set(["pending_payment", "awaiting_vendor", "preparing", "ready", "picked_up", "out_for_delivery"]);

function statusLine(order: ActiveOrder) {
  if (order.status === "pending_payment") return "Finish your payment";
  if (order.status === "awaiting_vendor") return `Waiting for ${order.vendors?.business_name ?? "the vendor"} to accept`;
  if (order.status === "preparing" && order.ready_eta) {
    const minutes = Math.max(1, Math.round((new Date(order.ready_eta).getTime() - Date.now()) / 60_000));
    return `Preparing · ready in about ${minutes} min`;
  }
  if (order.status === "preparing") return "Preparing your order";
  if (order.status === "ready") return order.fulfilment === "collection" ? "Ready for collection" : "Ready · rider is collecting";
  if (order.status === "picked_up" || order.status === "out_for_delivery") return "On the way to you";
  return "Order update";
}

export function ActiveOrderBar() {
  const path = usePathname();
  const [orders, setOrders] = useState<ActiveOrder[]>([]);
  const [paymentReturn, setPaymentReturn] = useState(false);
  const reload = useCallback(async () => {
    try {
      const response = await fetch("/api/orders", { cache: "no-store" });
      if (!response.ok) return;
      const body = await response.json() as { orders?: ActiveOrder[] };
      setOrders((body.orders ?? []).filter((order) => ACTIVE.has(order.status)));
    } catch (error) {
      console.error("Could not refresh active orders.", error);
    }
  }, []);

  useEffect(() => {
    setPaymentReturn(path === "/orders" && new URLSearchParams(window.location.search).has("paid"));
  }, [path]);

  useEffect(() => {
    void reload();
    const authRetry = window.setTimeout(() => void reload(), 1500);
    const timer = window.setInterval(() => void reload(), 15_000);
    window.addEventListener("focus", reload);
    return () => {
      window.clearTimeout(authRetry);
      window.clearInterval(timer);
      window.removeEventListener("focus", reload);
    };
  }, [reload]);

  if (path === "/checkout" || path.startsWith("/dev/") || paymentReturn || !orders.length) return null;
  const top = orders[0];
  if (orders.length === 1 && path === `/orders/${top.id}`) return null;
  const href = orders.length === 1 ? `/orders/${top.id}` : "/orders";
  return <Link href={href} className="fixed inset-x-0 z-30 mx-auto flex h-[var(--bar-h)] max-w-[480px] items-center gap-3 bg-[var(--primary-900)] px-4 text-white shadow-[var(--shadow-sheet)]" style={{ bottom: "calc(var(--nav-h) + env(safe-area-inset-bottom))" }}>
    <span className="text-2xl" aria-hidden>🛵</span>
    <span className="min-w-0 flex-1">
      <span className="block truncate text-sm font-semibold">{orders.length === 1 ? top.vendors?.business_name ?? `Order #${top.number}` : `${orders.length} active orders`}</span>
      <span className="block truncate text-xs opacity-90">{statusLine(top)}</span>
    </span>
    {top.status === "ready" && <span className="rounded-full bg-[var(--accent-500)] px-2 py-1 text-xs font-bold text-black">Code ready</span>}
    <span aria-hidden>›</span>
  </Link>;
}
