"use client";

import { useCallback, useEffect, useState } from "react";
import { zar } from "@/lib/money";
import { Loader } from "@/components/ui/loader";
import { useRealtimeRefresh } from "@/lib/realtime/use-realtime-refresh";

const statuses = [
  "all", "pending_payment", "awaiting_vendor", "preparing", "ready", "picked_up",
  "out_for_delivery", "delivered", "collected", "declined", "cancelled", "expired",
  "refunded", "no_show",
] as const;
type Order = {
  id: string;
  number: number;
  status: string;
  fulfilment: string;
  total_cents: number;
  created_at: string;
  vendor: { business_name: string } | null;
  customer: { full_name: string | null; phone_e164: string | null } | null;
  driver: { full_name?: string | null; phone_e164?: string | null; display_name?: string | null } | null;
  payment: { payment_method: string; payment_status: string } | null;
  supportTickets: { id: string; number: number; reporter_role: string; subject: string; status: string; created_at: string }[];
};

export function AdminOrders() {
  const [status, setStatus] = useState<(typeof statuses)[number]>("all");
  const [orders, setOrders] = useState<Order[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch(`/api/admin/orders?status=${status}`, { cache: "no-store" });
      const body = await response.json() as { orders?: Order[]; error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not load orders.");
      setOrders(body.orders ?? []);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load orders.");
    } finally {
      setLoading(false);
    }
  }, [status]);
  useRealtimeRefresh({ channelName: "admin-orders", table: "orders", onChange: reload });

  useEffect(() => {
    void reload();
    const timer = window.setInterval(() => void reload(), 60_000);
    return () => window.clearInterval(timer);
  }, [reload]);

  return <section>
    <label className="mb-4 block max-w-sm text-sm font-bold" htmlFor="order-status">Filter by status</label>
    <select id="order-status" className="field mb-5" value={status} onChange={(event) => setStatus(event.target.value as (typeof statuses)[number])}>
      {statuses.map((value) => <option key={value} value={value}>{value === "all" ? "All statuses" : value.replaceAll("_", " ")}</option>)}
    </select>
    {error && <p role="alert" className="mb-4 rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]">{error}</p>}
    {loading ? <div className="card p-5"><Loader size={48} label="Loading orders…" className="fm-loader--block" /></div> : orders.length === 0 ? <p className="card p-5 text-[var(--text-2)]">No orders found for this status.</p> :
      <div className="space-y-3">{orders.map((order) => <article key={order.id} className="card grid gap-3 p-4 sm:grid-cols-[1fr_auto] sm:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-extrabold">Order #{order.number}</h2>
            <span className="rounded-full bg-[var(--bg)] px-3 py-1 text-xs font-bold capitalize">{order.status.replaceAll("_", " ")}</span>
          </div>
          <p className="mt-1 text-sm">{order.vendor?.business_name ?? "Vendor unavailable"} · {order.fulfilment}</p>
          <p className="mt-1 text-sm text-[var(--text-2)]">{order.customer?.full_name || "Customer"}{order.customer?.phone_e164 ? ` · ${order.customer.phone_e164}` : ""}</p>
          {order.driver && <p className="mt-1 text-sm text-[var(--text-2)]">Driver: {order.driver.display_name || order.driver.full_name || "Assigned"}{order.driver.phone_e164 ? ` · ${order.driver.phone_e164}` : ""}</p>}
          <p className="mt-1 text-xs text-[var(--muted)]">{new Date(order.created_at).toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg" })}</p>
          <div className="mt-3 border-t border-[var(--border)] pt-3">
            <h3 className="text-sm font-extrabold">Parties and complaints</h3>
            {order.supportTickets.length ? <ul className="mt-2 space-y-1">
              {order.supportTickets.map((ticket) => <li key={ticket.id}>
                <a className="text-sm font-bold text-[var(--primary-700)] underline" href={`/admin/support/${encodeURIComponent(ticket.id)}`}>
                  T-{ticket.number} · {ticket.reporter_role} · {ticket.subject} · {ticket.status.replaceAll("_", " ")}
                </a>
              </li>)}
            </ul> : <p className="mt-1 text-xs text-[var(--text-2)]">No support requests linked to this order.</p>}
          </div>
        </div>
        <div className="sm:text-right">
          <p className="text-xl font-black">{zar(order.total_cents)}</p>
          <p className="text-sm capitalize text-[var(--text-2)]">{order.payment?.payment_method ?? "—"} · {order.payment?.payment_status ?? "—"}</p>
        </div>
      </article>)}</div>}
  </section>;
}
