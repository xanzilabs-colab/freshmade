"use client";

import { useEffect, useState } from "react";
import { zar } from "@/lib/money";
import { Loader } from "@/components/ui/loader";

type Merchant = {
  id: string;
  business_name: string;
  subscription_plan: "trial" | "daily" | "weekly";
  subscription_ends_at: string;
  is_store_active: boolean;
  payoutOwed: number;
  payoutSettled: number;
};

type Driver = {
  user_id: string;
  display_name: string;
  unremitted_cash_debt: number;
  is_cod_enabled: boolean;
};

function dateLabel(value: string) {
  return new Intl.DateTimeFormat("en-ZA", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

export function AdminReconciliation() {
  const [merchants, setMerchants] = useState<Merchant[]>([]);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  async function load() {
    setLoading(true);
    try {
      const response = await fetch("/api/admin/reconciliation", { cache: "no-store" });
      const body = await response.json() as { merchants?: Merchant[]; drivers?: Driver[]; error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not load reconciliation data.");
      setMerchants(body.merchants ?? []);
      setDrivers(body.drivers ?? []);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load reconciliation data.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, []);

  async function action(payload: Record<string, unknown>, key: string) {
    setBusy(key);
    setError("");
    try {
      const response = await fetch("/api/admin/reconciliation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not save reconciliation.");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save reconciliation.");
    } finally {
      setBusy("");
    }
  }

  if (loading) return <div className="card p-5"><Loader size={48} label="Loading finance reconciliation…" className="fm-loader--block" /></div>;

  return <section>
    {error && <p role="alert" className="mb-4 rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]">{error}</p>}
    <section className="card p-5">
      <h2 className="text-xl font-black">Merchant subscriptions</h2>
      <p className="mt-1 text-sm text-[var(--text-2)]">Record a Cash or Direct EFT renewal and activate the merchant immediately.</p>
      <div className="mt-4 grid gap-3">{merchants.map((merchant) => <article key={merchant.id} className="rounded-xl border border-[var(--border)] p-4">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-bold">{merchant.business_name}</h3><p className="text-sm text-[var(--text-2)]">{merchant.subscription_plan} · {merchant.is_store_active ? "Active" : "Paused"} · expires {dateLabel(merchant.subscription_ends_at)}</p></div><span className="font-black">{zar(Math.round(merchant.payoutOwed * 100))} owed</span></div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className="btn btn-secondary" disabled={Boolean(busy)} onClick={() => void action({ action: "subscription", merchantId: merchant.id, plan: "daily", paymentMethod: "cash" }, `subscription-${merchant.id}-daily`)}>Renew Daily · Cash</button>
          <button type="button" className="btn btn-secondary" disabled={Boolean(busy)} onClick={() => void action({ action: "subscription", merchantId: merchant.id, plan: "weekly", paymentMethod: "eft" }, `subscription-${merchant.id}-weekly`)}>Renew Weekly · EFT</button>
          <button type="button" className="btn btn-primary" disabled={Boolean(busy) || merchant.payoutOwed <= 0} onClick={() => {
            const reference = window.prompt("Payout reference")?.trim();
            if (!reference) return;
            void action({ action: "merchant_settlement", merchantId: merchant.id, amount: merchant.payoutOwed, reference }, `merchant-${merchant.id}`);
          }}>Mark payout settled</button>
        </div>
      </article>)}</div>
    </section>

    <section className="card mt-6 p-5">
      <h2 className="text-xl font-black">Driver COD cash settlements</h2>
      <p className="mt-1 text-sm text-[var(--text-2)]">COD assignments automatically resume below R500.00.</p>
      <div className="mt-4 grid gap-3">{drivers.map((driver) => <article key={driver.user_id} className="rounded-xl border border-[var(--border)] p-4">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-bold">{driver.display_name}</h3><p className="text-sm text-[var(--text-2)]">COD {driver.is_cod_enabled ? "enabled" : "paused"}</p></div><strong className="text-xl">{zar(Math.round(driver.unremitted_cash_debt * 100))}</strong></div>
        <button type="button" className="btn btn-primary mt-3" disabled={Boolean(busy) || driver.unremitted_cash_debt <= 0} onClick={() => {
          const amountText = window.prompt(`Cash received from ${driver.display_name} (R)`, driver.unremitted_cash_debt.toFixed(2));
          const amount = Number(amountText);
          if (!Number.isFinite(amount) || amount <= 0) return;
          const reference = window.prompt("Cash drop-off reference")?.trim();
          if (!reference) return;
          void action({ action: "driver_settlement", driverId: driver.user_id, amount, reference }, `driver-${driver.user_id}`);
        }}>Record cash settlement</button>
      </article>)}</div>
    </section>
  </section>;
}
