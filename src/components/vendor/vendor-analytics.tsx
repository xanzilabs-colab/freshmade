"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { zar } from "@/lib/money";
import { cachedFetch } from "@/lib/client-read-cache";

type Analytics = {
  days: { day: string; orders: number; revenue_cents: number }[];
  hours: { hour: number; orders: number; revenue_cents: number }[];
  topItems: { product_id: string; name: string; units: number; revenue_cents: number }[];
  slowItems: { id: string; name: string }[];
  promotions: { promotion_id: string; name: string; uses: number; discount_given_cents: number }[];
  averages: { orderCents: number; completedOrders: number; repeatCustomers: number };
};

function dateParam(date: Date) {
  return date.toISOString();
}

function Chart({ values, label }: { values: number[]; label: string }) {
  const max = Math.max(...values, 1);
  const width = 360 / Math.max(values.length, 1);
  return <svg className="mt-4 h-40 w-full" viewBox="0 0 360 160" role="img" aria-label={label}>
    {values.map((value, index) => {
      const height = Math.max(value ? 4 : 0, (value / max) * 132);
      return <rect key={index} x={index * width + Math.max(1, width * 0.14)} y={148 - height} width={Math.max(2, width * 0.72)} height={height} rx="3" fill="var(--primary-600)" />;
    })}
    <path d="M0 149.5H360" stroke="var(--line)" />
  </svg>;
}

export function VendorAnalytics() {
  const [range, setRange] = useState<"today" | "7d" | "30d">("7d");
  const [data, setData] = useState<Analytics | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    const to = new Date();
    const from = new Date(to);
    from.setDate(from.getDate() - (range === "today" ? 0 : range === "7d" ? 7 : 30));
    if (range === "today") from.setHours(0, 0, 0, 0);
    setBusy(true);
    setError("");
    void cachedFetch(`/api/vendor/analytics?from=${encodeURIComponent(dateParam(from))}&to=${encodeURIComponent(dateParam(to))}`)
      .then(async (response) => {
        const body = await response.json() as Analytics & { error?: string };
        if (!response.ok) throw new Error(body.error ?? "Could not load analytics.");
        if (active) setData(body);
      })
      .catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : "Could not load analytics."); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [range, retry]);

  const maxHour = data?.hours.reduce((best, row) => row.orders > best.orders ? row : best, { hour: 0, orders: 0, revenue_cents: 0 });
  return <main className="vendor-page vendor-analytics-page mx-auto max-w-3xl px-4 py-6 pb-32">
    <Link href="/vendor" className="font-bold text-[var(--primary-700)]">← Vendor home</Link>
    <p className="vendor-page-kicker">How your shop is doing</p>
    <h1 className="my-5 text-3xl font-black">Analytics</h1>
    <div className="vendor-range-switch mb-5" role="tablist" aria-label="Analytics date range">{(["today", "7d", "30d"] as const).map((value) => <button key={value} type="button" role="tab" aria-selected={range === value} className={range === value ? "is-active" : ""} onClick={() => setRange(value)}>{value === "today" ? "Today" : value === "7d" ? "7 days" : "30 days"}</button>)}</div>
    {error && <div className="rounded-xl bg-[var(--danger-bg)] p-4 text-sm text-[var(--danger)]" role="alert">{error}<button className="ml-2 underline" onClick={() => setRetry((value) => value + 1)}>Retry</button></div>}
    {busy && <div className="space-y-3"><div className="h-32 animate-pulse rounded-2xl bg-[var(--line)]" /><div className="h-32 animate-pulse rounded-2xl bg-[var(--line)]" /></div>}
    {!busy && data && <>
      <section className="vendor-analytics-summary grid grid-cols-2 gap-3">
        <article className="card p-4"><p className="text-sm text-[var(--muted)]">Average order value</p><p className="mt-2 text-2xl font-black">{zar(data.averages.orderCents)}</p></article>
        <article className="card p-4"><p className="text-sm text-[var(--muted)]">Repeat customers</p><p className="mt-2 text-2xl font-black">{data.averages.repeatCustomers}</p></article>
      </section>
      <section className="vendor-chart-card card mt-4 p-4"><h2 className="font-bold">Sales by day</h2>{data.days.length ? <><Chart values={data.days.map((row) => row.revenue_cents)} label="Sales by day" /><div className="flex flex-wrap gap-3 text-xs text-[var(--muted)]">{data.days.map((row) => <span key={row.day}>{new Date(row.day).toLocaleDateString(undefined, { weekday: "short", day: "numeric" })}: {zar(row.revenue_cents)}</span>)}</div></> : <p className="mt-3 text-sm text-[var(--muted)]">No completed sales in this period.</p>}</section>
      <section className="vendor-chart-card card mt-4 p-4"><h2 className="font-bold">Busiest hours</h2><Chart values={(data.hours.length ? data.hours : Array.from({ length: 24 }, (_, hour) => ({ hour, orders: 0 }))).map((row) => row.orders)} label="Orders by hour" /><p className="text-sm text-[var(--text-2)]">{maxHour?.orders ? `Your busiest time is around ${String(maxHour.hour).padStart(2, "0")}:00.` : "No completed orders in this period."}</p></section>
      <section className="card mt-4 p-4"><h2 className="font-bold">Top items</h2>{data.topItems.length ? <ol className="mt-3 space-y-3">{data.topItems.slice(0, 10).map((item, index) => <li key={item.product_id} className="flex items-center justify-between gap-3 text-sm"><span>{index + 1}. {item.name} · {item.units} sold</span><strong>{zar(item.revenue_cents)}</strong></li>)}</ol> : <p className="mt-3 text-sm text-[var(--muted)]">No items sold in this period.</p>}</section>
      <section className="card mt-4 p-4"><h2 className="font-bold">Slow items</h2>{data.slowItems.length ? <p className="mt-3 text-sm text-[var(--text-2)]">{data.slowItems.map((item) => item.name).join(" · ")}</p> : <p className="mt-3 text-sm text-[var(--muted)]">Every menu item had a sale in this period.</p>}</section>
      <section className="card mt-4 p-4"><h2 className="font-bold">Promotion performance</h2>{data.promotions.length ? <ul className="mt-3 space-y-3">{data.promotions.map((promo) => <li className="flex items-center justify-between gap-3 text-sm" key={promo.promotion_id}><span>{promo.name} · {promo.uses} uses</span><strong>{zar(promo.discount_given_cents)} off</strong></li>)}</ul> : <p className="mt-3 text-sm text-[var(--muted)]">No promotion activity in this period.</p>}</section>
    </>}
  </main>;
}
