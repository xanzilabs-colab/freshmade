"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { zar } from "@/lib/money";
import { CustomerHeader } from "./customer-header";

type Order = { id: string; number: number; status: string; fulfilment: string; total_cents: number; vendors?: { business_name: string } | null };

function readableStatus(status: string) {
  return status.replaceAll("_", " ");
}

export function OrdersList() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    fetch("/api/orders").then(async (response) => {
      if (!response.ok) throw new Error("Could not load orders.");
      const body = await response.json() as { orders: Order[] };
      setOrders(body.orders);
    }).catch(() => setOrders([])).finally(() => setLoaded(true));
  }, []);

  return <div className="customer-app cm-orders-page">
    <CustomerHeader />
    <main className="cm-page">
      <div className="cm-page-heading"><p className="cm-eyebrow">YOUR FRESHMADE ACTIVITY</p><h1>Your orders</h1></div>
      {!loaded ? <div className="cm-order-skeleton" aria-label="Loading orders" /> : orders.length ? <div className="cm-orders-list">{orders.map((order) => (
        <Link key={order.id} href={`/orders/${order.id}`} className="cm-order-card">
          <span className="cm-order-icon" aria-hidden>▤</span>
          <span className="cm-order-copy">
            <strong>{order.vendors?.business_name ?? "Local shop"} · #{order.number}</strong>
            <span>{readableStatus(order.status)} · {order.fulfilment}</span>
          </span>
          <strong className="cm-order-total">{zar(order.total_cents)}</strong>
          <span className="cm-order-chevron" aria-hidden>›</span>
        </Link>
      ))}</div> : <section className="cm-empty-state">
        <span className="cm-empty-icon" aria-hidden>🧾</span><h2>No orders yet</h2>
        <p>Your local food orders will show up here.</p>
        <Link className="cm-button" href="/order">Browse local food</Link>
      </section>}
    </main>
  </div>;
}
