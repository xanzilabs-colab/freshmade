"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader } from "@/components/ui/loader";
import { vendorSubscriptionState } from "@/lib/vendor-subscription-status";

type Subscription = {
  subscription_plan: "trial" | "daily" | "weekly";
  trial_ends_at: string | null;
  subscription_ends_at: string;
  is_store_active: boolean;
  created_at: string;
  status: string;
};

type Wallet = {
  available_cents: number;
  pending_cents: number;
};

type History = {
  id: string;
  plan: "daily" | "weekly";
  amount: number;
  payment_method: "paystack" | "cash" | "eft" | "wallet" | "wallet_paystack";
  period_start: string;
  period_end: string;
  created_at: string;
  status: "pending" | "paid" | "failed" | "expired" | "refunded";
  wallet_contribution_cents: number;
  paystack_amount_cents: number;
};

const plans = [
  { key: "daily" as const, title: "Daily Plan", price: "R35.00", cadence: "day", description: "24 hours of active store access with 0% commission and 0% in-store price markup." },
  { key: "weekly" as const, title: "Weekly Plan", price: "R180.00", cadence: "week", description: "7 full days of store access, 0% commission and 0% in-store price markup. Approximately R25.70 per day." },
];

function dateLabel(value: string) {
  return new Intl.DateTimeFormat("en-ZA", { dateStyle: "long", timeStyle: "short" }).format(new Date(value));
}

function planLabel(plan: Subscription["subscription_plan"]) {
  if (plan === "trial") return "7-Day Free Trial";
  if (plan === "daily") return "Daily Plan - R35/day";
  return "Weekly Plan - R180/week";
}

export function VendorSubscriptions() {
  const [subscription, setSubscription] = useState<Subscription | null>(null);
  const [history, setHistory] = useState<History[]>([]);
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [busyPlan, setBusyPlan] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);

  async function load() {
    try {
      const response = await fetch("/api/vendor/subscriptions", { cache: "no-store" });
      const body = await response.json() as { subscription?: Subscription; history?: History[]; wallet?: Wallet; error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not load your subscription.");
      setSubscription(body.subscription ?? null);
      setHistory(body.history ?? []);
      setWallet(body.wallet ?? null);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load your subscription.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const reference = params.get("reference");
    if (!reference) return;
    const cancelled = params.get("payment") === "cancelled";
    void (async () => {
      try {
        const response = await fetch("/api/vendor/subscriptions/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reference, ...(cancelled ? { cancel: true } : {}) }),
        });
        const body = await response.json() as { error?: string; status?: string };
        if (!response.ok) throw new Error(body.error ?? "Could not verify your payment.");
        window.history.replaceState({}, "", "/vendor/subscriptions");
        setMessage(body.status === "paid"
          ? "Subscription payment confirmed."
          : cancelled ? "Checkout cancelled. Your reserved wallet funds have been released." : "Subscription checkout updated.");
        await load();
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "Could not verify your payment.");
      }
    })();
  }, []);

  const status = useMemo(() => {
    if (!subscription) return "Trial";
    const state = vendorSubscriptionState(subscription.subscription_plan, subscription.subscription_ends_at, subscription.is_store_active);
    return state === "expired" ? "Expired" : state === "trial" ? "Trial" : state === "paused" ? "Paused" : "Active";
  }, [subscription]);
  const storeStatus = subscription?.is_store_active
    ? "Store Live"
    : subscription && ["draft", "pending_review"].includes(subscription.status)
      ? "Store not live yet"
      : status === "Expired" ? "Store Paused - Subscription Expired" : "Store Paused";
  const periodLabel = subscription?.subscription_plan === "trial" ? "Trial ends" : "Expires";

  async function selectPlan(plan: "daily" | "weekly") {
    setBusyPlan(plan);
    setError("");
    try {
      const response = await fetch("/api/vendor/subscriptions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan }),
      });
      const body = await response.json() as {
        redirectUrl?: string;
        paidWithWallet?: boolean;
        walletContributionCents?: number;
        paystackAmountCents?: number;
        error?: string;
      };
      if (!response.ok) throw new Error(body.error ?? "Could not start your payment.");
      if (body.paidWithWallet) {
        setMessage("The subscription was paid from your earnings wallet.");
        await load();
        return;
      }
      if (!body.redirectUrl) throw new Error("Could not start your Paystack checkout.");
      window.location.assign(body.redirectUrl);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not start your payment.");
      setBusyPlan("");
    }
  }

  if (loading) return <div className="card p-5"><Loader size={48} label="Loading subscription…" className="fm-loader--block" /></div>;

  return <section>
    {error && <p role="alert" className="mb-4 rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]">{error}</p>}
    {message && <p role="status" className="mb-4 rounded-xl bg-[#E8F6F3] p-3 text-sm font-semibold text-[#004F50]">{message}</p>}
    {subscription && <article className="card mb-6 p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm font-bold text-[var(--text-2)]">Current subscription</p>
          <h2 className="mt-1 text-2xl font-black">{planLabel(subscription.subscription_plan)}</h2>
          <p className="mt-2 text-sm">{storeStatus}</p>
        </div>
        <span className={`rounded-full px-3 py-1 text-xs font-bold ${status === "Active" ? "bg-[#E8F6F3] text-[#004F50]" : "bg-[#F7F1E6] text-[#0F2D2D]"}`}>{status}</span>
      </div>
      <p className="mt-4 text-sm text-[var(--text-2)]">{periodLabel} {dateLabel(subscription.subscription_ends_at)}</p>
    </article>}

    {wallet && <p className="mb-4 rounded-xl bg-[var(--bg)] p-4 text-sm">
      Earnings wallet available: <strong>{new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR" }).format(wallet.available_cents / 100)}</strong>.
      Subscription funds are used first; Paystack charges any remaining balance.
    </p>}

    <div className="grid gap-4 md:grid-cols-2">
      {plans.map((plan) => <article key={plan.key} className={`card p-5 ${plan.key === "weekly" ? "border-[#006060]" : ""}`}>
        {plan.key === "weekly" && <span className="mb-3 inline-block rounded-full bg-[#E8F6F3] px-3 py-1 text-xs font-bold text-[#004F50]">Recommended / Best Value</span>}
        <h2 className="text-xl font-black">{plan.title}</h2>
        <p className="mt-2 text-3xl font-black">{plan.price}<small className="text-sm font-semibold text-[var(--text-2)]"> / {plan.cadence}</small></p>
        <p className="mt-3 text-sm leading-6 text-[var(--text-2)]">{plan.description}</p>
        <button type="button" className="btn btn-primary mt-5 w-full" disabled={Boolean(busyPlan)} onClick={() => void selectPlan(plan.key)}>
          {busyPlan === plan.key ? "Processing…" : "Subscribe"}
        </button>
      </article>)}
    </div>
    <p className="mt-4 text-sm text-[var(--text-2)]">Paying via Cash or Direct EFT? Contact Admin to activate your selected plan manually.</p>

    <section className="card mt-6 overflow-hidden">
      <h2 className="p-5 text-lg font-black">Subscription payment history</h2>
      {history.length ? <div className="overflow-x-auto"><table className="w-full text-left text-sm">
        <thead><tr className="border-y border-[var(--border)] text-[var(--text-2)]"><th className="p-3">Date</th><th className="p-3">Plan</th><th className="p-3">Amount</th><th className="p-3">Payment</th><th className="p-3">Status</th><th className="p-3">Period covered</th></tr></thead>
        <tbody>{history.map((item) => <tr key={item.id} className="border-b border-[var(--border)]">
          <td className="p-3">{dateLabel(item.created_at)}</td>
          <td className="p-3 capitalize">{item.plan}</td>
          <td className="p-3 font-bold">R{Number(item.amount).toFixed(2)}</td>
          <td className="p-3">{item.payment_method === "wallet_paystack" ? "Wallet + Paystack" : item.payment_method === "wallet" ? "Earnings wallet" : item.payment_method.toUpperCase()}</td>
          <td className="p-3 capitalize">{item.status}</td>
          <td className="p-3">{dateLabel(item.period_start)} – {dateLabel(item.period_end)}</td>
        </tr>)}</tbody>
      </table></div> : <p className="p-5 text-sm text-[var(--text-2)]">No subscription payments yet.</p>}
    </section>
  </section>;
}
