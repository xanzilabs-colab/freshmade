"use client";

import { useEffect, useState } from "react";
import { Loader } from "@/components/ui/loader";
import { zar } from "@/lib/money";
import type { AdminReportPeriod } from "@/lib/admin-report-dates";

type Revenue = {
  grossSalesCents: number;
  orderRevenueCents: number;
  subscriptionRevenueCents: number;
  platformRevenueCents: number;
  resolvedRefundCents: number;
  allocatedRefundCents: number;
  netPlatformRevenueCents: number;
  vendorAllocatedCents: number;
  driverAllocatedCents: number;
  vendorWalletOwedCents: number;
  driverWalletOwedCents: number;
  vendorSubscriptionArrearsCents: number;
  pendingSubscriptionCount: number;
};

function Metric({ label, cents, detail }: { label: string; cents: number; detail?: string }) {
  return <article className="card p-4">
    <p className="text-sm text-[var(--text-2)]">{label}</p>
    <strong className="mt-1 block text-2xl">{zar(cents)}</strong>
    {detail && <p className="mt-1 text-xs text-[var(--text-2)]">{detail}</p>}
  </article>;
}

export function AdminRevenueReport() {
  const [period, setPeriod] = useState<AdminReportPeriod>("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [report, setReport] = useState<Revenue | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (period === "custom" && (!from || !to)) {
      setReport(null);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    void (async () => {
      setLoading(true);
      try {
        const params = new URLSearchParams({ period });
        if (period === "custom") {
          params.set("from", from);
          params.set("to", to);
        }
        const response = await fetch(`/api/admin/reports/revenue?${params}`, { cache: "no-store", signal: controller.signal });
        const body = await response.json() as Revenue & { error?: string };
        if (!response.ok) throw new Error(body.error ?? "Could not load revenue data.");
        setReport(body);
        setError("");
      } catch (reason) {
        if (!controller.signal.aborted) {
          setReport(null);
          setError(reason instanceof Error ? reason.message : "Could not load revenue data.");
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [period, from, to]);

  return <section>
    <div className="card mb-5 flex flex-wrap items-end gap-3 p-4">
      <label className="grid gap-1 text-sm font-semibold">Period
        <select className="field min-w-40" value={period} onChange={(event) => setPeriod(event.target.value as AdminReportPeriod)}>
          <option value="all">All time</option>
          <option value="today">Today</option>
          <option value="week">This week</option>
          <option value="custom">Custom date range</option>
        </select>
      </label>
      {period === "custom" && <>
        <label className="grid gap-1 text-sm font-semibold">From
          <input className="field" type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
        </label>
        <label className="grid gap-1 text-sm font-semibold">Through
          <input className="field" type="date" value={to} onChange={(event) => setTo(event.target.value)} />
        </label>
      </>}
    </div>
    {period === "custom" && (!from || !to) && <p className="mb-4 text-sm text-[var(--text-2)]">Choose both dates. The end date is included.</p>}
    {error && <p role="alert" className="mb-4 rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]">{error}</p>}
    {loading ? <div className="card p-5"><Loader size={48} label="Loading revenue report…" className="fm-loader--block" /></div> : report && <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="Gross sales" cents={report.grossSalesCents} />
        <Metric label="Platform revenue" cents={report.platformRevenueCents} detail={`Orders ${zar(report.orderRevenueCents)} · subscriptions ${zar(report.subscriptionRevenueCents)}`} />
        <Metric label="Net platform revenue" cents={report.netPlatformRevenueCents} detail={`Resolved refunds deducted: ${zar(report.resolvedRefundCents)}`} />
        <Metric label="Refunds allocated" cents={report.allocatedRefundCents} detail="Pending or processing refunds" />
        <Metric label="Allocated to vendors" cents={report.vendorAllocatedCents} />
        <Metric label="Allocated to drivers" cents={report.driverAllocatedCents} />
        <Metric label="Owed to vendors" cents={report.vendorWalletOwedCents} detail="Current unsettled vendor earnings" />
        <Metric label="Owed to drivers" cents={report.driverWalletOwedCents} detail="Current unsettled driver earnings" />
        <Metric label="Unpaid subscription balances" cents={report.vendorSubscriptionArrearsCents} detail={`${report.pendingSubscriptionCount} pending subscription checkouts; wallet funds already reserved are excluded`} />
      </div>
      <p className="mt-3 text-xs text-[var(--text-2)]">Sales and revenue use South African time. Current outstanding wallet balances are a live snapshot and do not change with the selected period.</p>
    </>}
  </section>;
}
