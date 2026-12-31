"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { zar } from "@/lib/money";

type Payout = {
  id: string;
  amount: number;
  status: "pending" | "approved" | "completed";
  eft_reference: string | null;
  created_at: string;
  approved_at: string | null;
  completed_at: string | null;
};

type Wallet = {
  total_earned: number;
  total_paid_out: number;
  available_for_request: number;
};

const tabs = [
  { key: "pending", label: "Pending", description: "Waiting for admin review." },
  { key: "approved", label: "Approved", description: "Transfer initiated by admin; waiting for bank reflection." },
  { key: "completed", label: "Completed", description: "Funds have reflected in your bank account." },
] as const;

function dateLabel(value: string | null) {
  if (!value) return "Not yet";
  return new Intl.DateTimeFormat("en-ZA", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

export function PayoutRequest({ audience = "vendor" }: { audience?: "vendor" | "driver" }) {
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [bankDetailsSaved, setBankDetailsSaved] = useState(false);
  const [tab, setTab] = useState<(typeof tabs)[number]["key"]>("pending");
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [warning, setWarning] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [onlyPayShap, setOnlyPayShap] = useState(false);
  const [payshapFeesOwedCents, setPayshapFeesOwedCents] = useState(0);

  const load = useCallback(async () => {
    try {
      const endpoint = audience === "driver" ? "/api/driver/wallet" : "/api/vendor/wallet";
      const response = await fetch(endpoint, { cache: "no-store" });
      const body = await response.json() as { wallet?: Wallet; payouts?: Payout[]; bankDetailsSaved?: boolean; onlyPayShap?: boolean; payshapFeesOwedCents?: number; error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not load payout details.");
      setWallet(body.wallet ?? null);
      setPayouts(body.payouts ?? []);
      setBankDetailsSaved(Boolean(body.bankDetailsSaved));
      setOnlyPayShap(audience === "vendor" && body.onlyPayShap === true);
      setPayshapFeesOwedCents(Number(body.payshapFeesOwedCents ?? 0));
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load payout details.");
    } finally {
      setLoading(false);
    }
  }, [audience]);

  useEffect(() => { void load(); }, [load]);

  const available = Number(wallet?.available_for_request ?? 0);
  const visiblePayouts = useMemo(() => payouts.filter((payout) => payout.status === tab), [payouts, tab]);

  function openRequest() {
    setAmount(available.toFixed(2));
    setWarning("");
    setError("");
    setOpen(true);
  }

  function updateAmount(value: string) {
    const cleaned = value.replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1");
    const parsed = Number(cleaned);
    if (cleaned && Number.isFinite(parsed) && parsed > available) {
      setAmount(available.toFixed(2));
      setWarning(`Amount cannot exceed your available balance of R${available.toFixed(2)}`);
      return;
    }
    setAmount(cleaned);
    setWarning("");
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const parsed = Number(amount);
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed > available) return;
    setBusy(true);
    setError("");
    try {
      const endpoint = audience === "driver" ? "/api/driver/wallet" : "/api/vendor/wallet";
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: parsed }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not request a payout.");
      setOpen(false);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not request a payout.");
    } finally {
      setBusy(false);
    }
  }

  const parsedAmount = Number(amount);
  const amountInvalid = !amount || !Number.isFinite(parsedAmount) || parsedAmount <= 0 || parsedAmount > available;

  return <section className="mt-6">
    {error && <p role="alert" className="mb-4 rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]">{error}</p>}
    <div className="card p-5">
      <p className="text-sm font-bold text-[var(--text-2)]">Available for Request</p>
      <strong className="mt-1 block text-4xl">{loading ? "…" : zar(Math.round(available * 100))}</strong>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <p className="text-sm text-[var(--text-2)]">Total earned to date <b className="block text-base text-[var(--text)]">{zar(Math.round(Number(wallet?.total_earned ?? 0) * 100))}</b></p>
        <p className="text-sm text-[var(--text-2)]">Total paid out <b className="block text-base text-[var(--text)]">{zar(Math.round(Number(wallet?.total_paid_out ?? 0) * 100))}</b></p>
      </div>
      {onlyPayShap && <p className="mt-3 rounded-xl bg-[var(--warning-bg)] p-3 text-sm">PayShap fees owed to Fetcha: <b>{zar(payshapFeesOwedCents)}</b></p>}
      {onlyPayShap && <p className="mt-4 rounded-xl bg-[var(--warning-bg)] p-3 text-sm">Vendor payouts are disabled in PayShap-only mode. Earnings remain in this wallet.</p>}
      <button type="button" className="btn btn-primary mt-5 w-full" disabled={onlyPayShap || loading || available <= 0 || !bankDetailsSaved} onClick={openRequest}>
        {available <= 0 ? "No balance available" : "Request Payout"}
      </button>
      {!bankDetailsSaved && !loading && <p className="mt-3 text-sm text-[var(--danger)]">
        Save your South African bank details before requesting a payout. {audience === "vendor" && <a className="font-bold underline" href="/vendor/settings/bank">Add bank details</a>}
      </p>}
    </div>

    <div className="mt-6">
      <div className="payout-status-tabs" role="tablist" aria-label="Payout status">
        {tabs.map((item) => <button key={item.key} type="button" role="tab" aria-selected={tab === item.key} className={tab === item.key ? "is-active" : ""} onClick={() => setTab(item.key)}>{item.label}</button>)}
      </div>
      <p className="mt-3 text-sm text-[var(--text-2)]">{tabs.find((item) => item.key === tab)?.description}</p>
      <div className="mt-3 grid gap-3">
        {visiblePayouts.map((payout) => <article key={payout.id} className="card p-4">
          <div className="flex items-start justify-between gap-3"><b className="text-xl">{zar(Math.round(Number(payout.amount) * 100))}</b><span className="rounded-full bg-[var(--bg)] px-3 py-1 text-xs font-bold capitalize">{payout.status}</span></div>
          <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
            <div><dt className="text-[var(--text-2)]">Requested</dt><dd>{dateLabel(payout.created_at)}</dd></div>
            <div><dt className="text-[var(--text-2)]">Transfer initiated</dt><dd>{dateLabel(payout.approved_at)}</dd></div>
            <div><dt className="text-[var(--text-2)]">Reflected</dt><dd>{dateLabel(payout.completed_at)}</dd></div>
          </dl>
          {payout.eft_reference && <p className="mt-3 text-xs text-[var(--text-2)]">Reference: {payout.eft_reference}</p>}
        </article>)}
        {!visiblePayouts.length && <p className="card p-5 text-sm text-[var(--text-2)]">No {tab} payout requests.</p>}
      </div>
    </div>

    {open && <div className="fixed inset-0 z-[100] grid place-items-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-label="Request payout">
      <form onSubmit={submit} className="w-full max-w-xl rounded-2xl bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4"><div><p className="text-sm font-bold text-[var(--text-2)]">Available for Request</p><strong className="mt-1 block text-2xl">{zar(Math.round(available * 100))}</strong></div><button type="button" className="btn btn-light" onClick={() => setOpen(false)}>Close</button></div>
        <label className="mt-8 block text-center text-sm font-bold">Payout amount</label>
        <div className="mt-2 flex items-center justify-center gap-2 text-5xl font-black"><span>R</span><input className="w-full max-w-xs border-0 bg-transparent text-center text-5xl font-black outline-none" inputMode="decimal" autoFocus value={amount} onChange={(event) => updateAmount(event.target.value)} aria-describedby="payout-warning" /></div>
        <p id="payout-warning" role="alert" className="mt-3 min-h-5 text-center text-sm text-[var(--danger)]">{warning}</p>
        <button type="submit" className="btn btn-primary mt-5 w-full" disabled={busy || amountInvalid}>{busy ? "Requesting…" : "Submit Payout Request"}</button>
      </form>
    </div>}
  </section>;
}
