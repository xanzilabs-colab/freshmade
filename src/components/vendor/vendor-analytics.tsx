"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { zar } from "@/lib/money";
import { displayProductName } from "@/lib/product-display";
import { cachedFetch } from "@/lib/client-read-cache";

type Analytics = {
  from: string;
  to: string;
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

type ChartPoint = { label: string; value: number };
type ChartKind = "line" | "bar";

function chartTicks(maxValue: number) {
  const rawStep = Math.max(maxValue, 1) / 4;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const normalized = rawStep / magnitude;
  const step = (normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10) * magnitude;
  const maxTick = Math.ceil(maxValue / step) * step || step;
  const ticks: number[] = [];
  for (let value = 0; value <= maxTick + step / 100; value += step) ticks.push(value);
  return { max: maxTick, ticks };
}

function Chart({
  points,
  label,
  xAxisLabel,
  yAxisLabel,
  valueFormatter,
  kind,
}: {
  points: ChartPoint[];
  label: string;
  xAxisLabel: string;
  yAxisLabel: string;
  valueFormatter: (value: number) => string;
  kind: ChartKind;
}) {
  const width = 640;
  const height = 276;
  const plot = { left: 70, right: 18, top: 20, bottom: 56 };
  const plotWidth = width - plot.left - plot.right;
  const plotHeight = height - plot.top - plot.bottom;
  const { max, ticks } = chartTicks(Math.max(...points.map((point) => point.value), 0));
  const coordinates = points.map((point, index) => ({
    ...point,
    x: kind === "bar"
      ? plot.left + (index + 0.5) * plotWidth / points.length
      : points.length === 1 ? plot.left + plotWidth / 2 : plot.left + index * plotWidth / (points.length - 1),
    y: plot.top + (1 - point.value / max) * plotHeight,
  }));
  const labelStep = points.length > 12 ? Math.ceil(points.length / 7) : points.length > 8 ? 2 : 1;
  const linePath = coordinates.map((point, index) => `${index ? "L" : "M"} ${point.x} ${point.y}`).join(" ");
  const areaPath = `${linePath} L ${coordinates.at(-1)?.x ?? plot.left} ${plot.top + plotHeight} L ${coordinates[0]?.x ?? plot.left} ${plot.top + plotHeight} Z`;
  const barWidth = Math.min(24, Math.max(4, (plotWidth / Math.max(points.length, 1)) * 0.64));

  return <div className="vendor-chart-wrap">
    <svg className="vendor-analytics-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${label}. Horizontal axis: ${xAxisLabel}. Vertical axis: ${yAxisLabel}.`}>
      <title>{label}</title>
      {ticks.map((tick) => {
        const y = plot.top + (1 - tick / max) * plotHeight;
        return <g key={tick}>
          <line className="vendor-chart-gridline" x1={plot.left} x2={width - plot.right} y1={y} y2={y} />
          <text className="vendor-chart-axis-value" x={plot.left - 10} y={y + 4} textAnchor="end">{valueFormatter(tick)}</text>
        </g>;
      })}
      <line className="vendor-chart-axis" x1={plot.left} x2={plot.left} y1={plot.top} y2={plot.top + plotHeight} />
      <line className="vendor-chart-axis" x1={plot.left} x2={width - plot.right} y1={plot.top + plotHeight} y2={plot.top + plotHeight} />
      {kind === "line" && <>
        <path className="vendor-chart-area" d={areaPath} />
        <path className="vendor-chart-line" d={linePath} />
      </>}
      {coordinates.map((point, index) => kind === "bar"
        ? <rect
          className="vendor-chart-bar"
          key={`${point.label}-${index}`}
          x={point.x - barWidth / 2}
          y={point.value === 0 ? plot.top + plotHeight - 1 : point.y}
          width={barWidth}
          height={point.value === 0 ? 1 : plot.top + plotHeight - point.y}
          rx="3"
        ><title>{point.label}: {valueFormatter(point.value)}</title></rect>
        : <circle className="vendor-chart-point" key={`${point.label}-${index}`} cx={point.x} cy={point.y} r="4">
          <title>{point.label}: {valueFormatter(point.value)}</title>
        </circle>)}
      {coordinates.map((point, index) => index % labelStep === 0 || index === coordinates.length - 1
        ? <text className="vendor-chart-axis-value" key={`label-${point.label}-${index}`} x={point.x} y={height - 29} textAnchor="middle">{point.label}</text>
        : null)}
      <text className="vendor-chart-axis-title" x={plot.left + plotWidth / 2} y={height - 5} textAnchor="middle">{xAxisLabel}</text>
      <text className="vendor-chart-axis-title" transform={`translate(16 ${plot.top + plotHeight / 2}) rotate(-90)`} textAnchor="middle">{yAxisLabel}</text>
    </svg>
  </div>;
}

function southAfricanDateKey(date: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Johannesburg",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(date));
  const values = new Map(parts.map((part) => [part.type, part.value]));
  return `${values.get("year")}-${values.get("month")}-${values.get("day")}`;
}

function datesInRange(from: string, to: string) {
  const start = southAfricanDateKey(from);
  const end = southAfricanDateKey(to);
  const [startYear, startMonth, startDay] = start.split("-").map(Number);
  const [endYear, endMonth, endDay] = end.split("-").map(Number);
  const endTime = Date.UTC(endYear, endMonth - 1, endDay);
  const dates: string[] = [];
  for (let time = Date.UTC(startYear, startMonth - 1, startDay); time <= endTime; time += 24 * 60 * 60 * 1000) {
    dates.push(new Date(time).toISOString().slice(0, 10));
  }
  return dates;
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
  const dailyRows = new Map(data?.days.map((row) => [row.day.slice(0, 10), row]) ?? []);
  const dailyPoints = data ? datesInRange(data.from, data.to).map((day) => ({
    label: new Intl.DateTimeFormat(undefined, { timeZone: "Africa/Johannesburg", weekday: "short", day: "numeric" })
      .format(new Date(`${day}T12:00:00Z`)),
    value: dailyRows.get(day)?.revenue_cents ?? 0,
  })) : [];
  const hourlyRows = new Map(data?.hours.map((row) => [row.hour, row]) ?? []);
  const hourlyPoints = Array.from({ length: 24 }, (_, hour) => ({
    label: `${String(hour).padStart(2, "0")}:00`,
    value: hourlyRows.get(hour)?.orders ?? 0,
  }));
  return <main className="vendor-page vendor-analytics-page mx-auto max-w-3xl px-4 py-6 pb-32">
    <Link href="/vendor" className="font-bold text-[var(--primary-700)]">{"<"} Vendor home</Link>
    <p className="vendor-page-kicker">How your shop is doing</p>
    <h1 className="my-5 text-3xl font-black">Analytics</h1>
    <div className="vendor-range-switch mb-5" role="tablist" aria-label="Analytics date range">{(["today", "7d", "30d"] as const).map((value) => <button key={value} type="button" role="tab" aria-selected={range === value} className={range === value ? "is-active" : ""} onClick={() => setRange(value)}>{value === "today" ? "Today" : value === "7d" ? "7 days" : "30 days"}</button>)}</div>
    {error && <div className="fm-snackbar fm-snackbar--error" role="alert"><span>{error}</span><button type="button" className="fm-retry-button" onClick={() => setRetry((value) => value + 1)}>Try again</button></div>}
    {busy && <div className="space-y-3"><div className="h-32 animate-pulse rounded-2xl bg-[var(--line)]" /><div className="h-32 animate-pulse rounded-2xl bg-[var(--line)]" /></div>}
    {!busy && data && <>
      <section className="vendor-analytics-summary">
        <article className="card vendor-analytics-metric"><p>Average order value</p><strong>{zar(data.averages.orderCents)}</strong></article>
        <article className="card vendor-analytics-metric"><p>Repeat customers</p><strong>{data.averages.repeatCustomers}</strong></article>
      </section>
      <section className="vendor-chart-card card"><h2>Earnings by day</h2><p className="vendor-chart-description">Completed order earnings over time</p><Chart points={dailyPoints} label="Earnings by day" xAxisLabel="Day" yAxisLabel="Earnings (ZAR)" valueFormatter={zar} kind="line" />{!data.days.length && <p className="vendor-chart-note">No completed sales in this period.</p>}</section>
      <section className="vendor-chart-card card"><h2>Busiest hours</h2><p className="vendor-chart-description">Completed orders by hour of day</p><Chart points={hourlyPoints} label="Orders by hour" xAxisLabel="Hour of day" yAxisLabel="Completed orders" valueFormatter={(value) => String(value)} kind="bar" /><p className="vendor-chart-note">{maxHour?.orders ? `Your busiest time is around ${String(maxHour.hour).padStart(2, "0")}:00.` : "No completed orders in this period."}</p></section>
      <section className="card mt-4 p-4"><h2 className="font-bold">Top items</h2>{data.topItems.length ? <ol className="mt-3 space-y-3">{data.topItems.slice(0, 10).map((item, index) => <li key={item.product_id} className="flex items-center justify-between gap-3 text-sm"><span>{index + 1}. {displayProductName(item.name)} · {item.units} sold</span><strong>{zar(item.revenue_cents)}</strong></li>)}</ol> : <p className="mt-3 text-sm text-[var(--muted)]">No items sold in this period.</p>}</section>
      <section className="card mt-4 p-4"><h2 className="font-bold">Slow items</h2>{data.slowItems.length ? <p className="mt-3 text-sm text-[var(--text-2)]">{data.slowItems.map((item) => displayProductName(item.name)).join(" · ")}</p> : <p className="mt-3 text-sm text-[var(--muted)]">Every menu item had a sale in this period.</p>}</section>
      <section className="card mt-4 p-4"><h2 className="font-bold">Promotion performance</h2>{data.promotions.length ? <ul className="mt-3 space-y-3">{data.promotions.map((promo) => <li className="flex items-center justify-between gap-3 text-sm" key={promo.promotion_id}><span>{promo.name} · {promo.uses} uses</span><strong>{zar(promo.discount_given_cents)} off</strong></li>)}</ul> : <p className="mt-3 text-sm text-[var(--muted)]">No promotion activity in this period.</p>}</section>
    </>}
  </main>;
}
