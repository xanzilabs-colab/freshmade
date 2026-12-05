"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { zar } from "@/lib/money";
import { CustomerSession } from "./cart-store";

type Order = { id: string; number: number; status: string; fulfilment: string; total_cents: number; vendors?: { business_name: string } | null };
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
  return <><CustomerSession /><main className="mx-auto min-h-screen max-w-xl px-4 py-8 pb-40"><Link className="font-bold text-[var(--primary-700)]" href="/">← Freshamade</Link><h1 className="my-7 text-3xl font-black">Your orders</h1>{!loaded ? <div className="skeleton h-32" /> : orders.length ? <div className="space-y-3">{orders.map((order) => <Link key={order.id} href={`/orders/${order.id}`} className="card flex items-center justify-between p-4"><div><p className="font-bold">{order.vendors?.business_name ?? "Local shop"} · #{order.number}</p><p className="mt-1 text-sm capitalize text-[var(--text-2)]">{order.status.replaceAll("_", " ")} · {order.fulfilment}</p></div><strong>{zar(order.total_cents)}</strong></Link>)}</div> : <section className="card p-7 text-center"><div className="text-5xl">🧾</div><h2 className="mt-3 font-bold">No orders yet</h2><Link className="btn btn-primary mt-5 w-full" href="/">Browse local food</Link></section>}</main></>;
}
