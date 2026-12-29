"use client";

import { useEffect, useState } from "react";
import { Loader } from "@/components/ui/loader";
import { zar } from "@/lib/money";
import type { AdminReportPeriod } from "@/lib/admin-report-dates";

type Summary = {
  order_count: number;
  completed_paid_orders: number;
  completed_sales_cents: number;
  service_fee_cents: number;
  vendor_allocated_cents: number;
  driver_allocated_cents: number;
  platform_revenue_cents: number;
};

type Order = {
  id: string;
  number: string | number | null;
  created_at: string;
  status: string;
  fulfilment: string | null;
  payment_option: string | null;
  payment_status: string | null;
  food_subtotal: number | null;
  discount_cents: number | null;
  total_customer_payable: number | null;
  service_fee: number | null;
  delivery_fee: number | null;
  merchant_payout: number | null;
  driver_payout: number | null;
  platform_revenue: number | null;
  vendor_name: string | null;
  customer_name: string | null;
  payment_method: string | null;
  provider: string | null;
};

const pageSize = 50;

function dateLabel(value: string) {
  return new Intl.DateTimeFormat("en-ZA", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Johannesburg",
  }).format(new Date(value));
}

export function AdminSalesReport() {
  const [period, setPeriod] = useState<AdminReportPeriod>("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [offset, setOffset] = useState(0);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (period === "custom" && (!from || !to)) {
      setSummary(null);
      setOrders([]);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    void (async () => {
      setLoading(true);
      try {
        const params = new URLSearchParams({ period, limit: String(pageSize), offset: String(offset) });
        if (period === "custom") {
          params.set("from", from);
          params.set("to", to);
        }
        const response = await fetch(`/api/admin/reports/sales?${params}`, { cache: "no-store", signal: controller.signal });
        const body = await response.json() as { summary?: Summary; orders?: Order[]; error?: string };
        if (!response.ok) throw new Error(body.error ?? "Could not load sales data.");
        setSummary(body.summary ?? null);
        setOrders(body.orders ?? []);
        setError("");
      } catch (reason) {
        if (!controller.signal.aborted) {
          setSummary(null);
          setOrders([]);
          setError(reason instanceof Error ? reason.message : "Could not load sales data.");
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [period, from, to, offset]);

  function changePeriod(value: AdminReportPeriod) {
    setPeriod(value);
    setOffset(0);
  }

  return <section>
    <div className="card mb-5 flex flex-wrap items-end gap-3 p-4">
      <label className="grid gap-1 text-sm font-semibold">Period
        <select className="field min-w-40" value={period} onChange={(event) => changePeriod(event.target.value as AdminReportPeriod)}>
          <option value="all">All time</option>
          <option value="today">Today</option>
          <option value="week">This week</option>
          <option value="custom">Custom date range</option>
        </select>
      </label>
      {period === "custom" && <>
        <label className="grid gap-1 text-sm font-semibold">From
          <input className="field" type="date" value={from} onChange={(event) => { setFrom(event.target.value); setOffset(0); }} />
        </label>
        <label className="grid gap-1 text-sm font-semibold">Through
          <input className="field" type="date" value={to} onChange={(event) => { setTo(event.target.value); setOffset(0); }} />
        </label>
      </>}
    </div>

    {period === "custom" && (!from || !to) && <p className="mb-4 text-sm text-[var(--text-2)]">Choose both dates. The end date is included.</p>}
    {error && <p role="alert" className="mb-4 rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]">{error}</p>}
    {loading ? <div className="card p-5"><Loader size={48} label="Loading sales report…" className="fm-loader--block" /></div> : <>
      {summary && <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <article className="card p-4"><p className="text-sm text-[var(--text-2)]">Orders</p><strong className="text-2xl">{summary.order_count}</strong><p className="text-xs text-[var(--text-2)]">{summary.completed_paid_orders} completed and paid</p></article>
        <article className="card p-4"><p className="text-sm text-[var(--text-2)]">Completed sales</p><strong className="text-2xl">{zar(summary.completed_sales_cents)}</strong></article>
        <article className="card p-4"><p className="text-sm text-[var(--text-2)]">Vendor allocation</p><strong className="text-2xl">{zar(summary.vendor_allocated_cents)}</strong></article>
        <article className="card p-4"><p className="text-sm text-[var(--text-2)]">Platform revenue</p><strong className="text-2xl">{zar(summary.platform_revenue_cents)}</strong><p className="text-xs text-[var(--text-2)]">Service fees: {zar(summary.service_fee_cents)}</p></article>
      </div>}
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[1050px] text-left text-sm">
          <thead><tr className="border-b border-[var(--border)] text-[var(--text-2)]">
            <th className="p-3">Date / order</th><th className="p-3">Customer</th><th className="p-3">Vendor</th>
            <th className="p-3">Status / payment</th><th className="p-3">Customer total</th><th className="p-3">Vendor</th>
            <th className="p-3">Driver</th><th className="p-3">Platform</th>
          </tr></thead>
          <tbody>{orders.map((order) => <tr key={order.id} className="border-b border-[var(--border)] align-top">
            <td className="p-3"><strong>{order.number ?? order.id.slice(0, 8)}</strong><p className="mt-1 text-xs text-[var(--text-2)]">{dateLabel(order.created_at)}</p></td>
            <td className="p-3">{order.customer_name ?? "—"}</td>
            <td className="p-3">{order.vendor_name ?? "—"}</td>
            <td className="p-3 capitalize">{order.status.replaceAll("_", " ")}<p className="mt-1 text-xs text-[var(--text-2)]">{order.payment_method ?? "—"} · {order.payment_status ?? "—"}</p></td>
            <td className="p-3 font-semibold">{zar(Math.round((order.total_customer_payable ?? 0) * 100))}</td>
            <td className="p-3">{zar(Math.round((order.merchant_payout ?? 0) * 100))}</td>
            <td className="p-3">{zar(Math.round((order.driver_payout ?? 0) * 100))}</td>
            <td className="p-3">{zar(Math.round((order.platform_revenue ?? 0) * 100))}</td>
          </tr>)}
          {!orders.length && <tr><td className="p-5 text-center text-[var(--text-2)]" colSpan={8}>No orders found for this period.</td></tr>}
          </tbody>
        </table>
        <div className="flex items-center justify-between border-t border-[var(--border)] p-3 text-sm">
          <span>{summary ? `Showing ${orders.length ? offset + 1 : 0}–${offset + orders.length} of ${summary.order_count}` : ""}</span>
          <div className="flex gap-2">
            <button type="button" className="btn btn-secondary" disabled={offset === 0 || loading} onClick={() => setOffset(Math.max(0, offset - pageSize))}>Previous</button>
            <button type="button" className="btn btn-secondary" disabled={loading || offset + pageSize >= (summary?.order_count ?? 0)} onClick={() => setOffset(offset + pageSize)}>Next</button>
          </div>
        </div>
      </div>
    </>}
  </section>;
}
