"use client";

import { useEffect, useMemo, useState } from "react";
import { zar } from "@/lib/money";

type Payout = {
  id: string;
  payoutType: "vendor" | "driver";
  recipientName: string;
  accountName: string | null;
  amount_cents: number;
  status: string;
  method: string;
  requested_at: string;
  paid_at: string | null;
  processed_at: string | null;
  reference: string | null;
  transfer_code: string | null;
  paystack_status: string | null;
  paystack_checked_at: string | null;
  processedBy: string | null;
};
type Bank = { bankName: string; accountType: string | null; accountHolder: string; accountNumber: string; branchCode: string };

const statuses = ["all", "requested", "processing", "paid", "failed", "cancelled"] as const;

function dateLabel(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat("en-ZA", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Johannesburg",
  }).format(date);
}

function statusStyle(status: string) {
  if (status === "paid" || status === "success") return "bg-[#eaf6ed] text-[#28643a]";
  if (status === "failed" || status === "reversed") return "bg-[#fff0ef] text-[#a33e32]";
  if (status === "processing" || status === "pending") return "bg-[#fff7e6] text-[#91620a]";
  return "bg-[var(--bg)] text-[var(--text-2)]";
}

export function AdminPayouts() {
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [bankDetails, setBankDetails] = useState<Record<string, Bank>>({});
  const [filter, setFilter] = useState<(typeof statuses)[number]>("all");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [actingId, setActingId] = useState("");

  async function reload() {
    setLoading(true);
    try {
      const response = await fetch("/api/admin/payouts", { cache: "no-store" });
      const body = await response.json() as { payouts?: Payout[]; error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not load payout history.");
      setPayouts(body.payouts ?? []);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load payout history.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void reload(); }, []);

  const visiblePayouts = useMemo(
    () => payouts.filter((payout) => filter === "all" || payout.status === filter),
    [filter, payouts],
  );
  const requestedCount = payouts.filter((payout) => payout.status === "requested").length;
  const processingCount = payouts.filter((payout) => payout.status === "processing").length;
  const paidCount = payouts.filter((payout) => payout.status === "paid").length;

  async function action(payout: Payout, actionName: "paid" | "failed") {
    const reference = actionName === "paid"
      ? window.prompt("Enter the bank or Paystack payment reference:", payout.reference ?? "")
      : undefined;
    if (actionName === "paid" && !reference?.trim()) return;
    setActingId(payout.id);
    setError("");
    try {
      const response = await fetch("/api/admin/payouts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          payoutId: payout.id,
          payoutType: payout.payoutType,
          action: actionName,
          ...(reference ? { reference: reference.trim() } : {}),
        }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not update this payout.");
      await reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update this payout.");
    } finally {
      setActingId("");
    }
  }

  async function checkPaystack(payout: Payout) {
    setActingId(payout.id);
    setError("");
    try {
      const response = await fetch("/api/admin/payouts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ payoutId: payout.id, payoutType: payout.payoutType, action: "check_paystack" }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not check the Paystack transfer.");
      await reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not check the Paystack transfer.");
    } finally {
      setActingId("");
    }
  }

  async function showBankDetails(payoutId: string) {
    setActingId(payoutId);
    setError("");
    try {
      const response = await fetch(`/api/admin/payouts/${payoutId}/bank-details`, { cache: "no-store" });
      const body = await response.json() as { bank?: Bank; error?: string };
      const bank = body.bank;
      if (!response.ok || !bank) throw new Error(body.error ?? "Could not load bank details.");
      setBankDetails((current) => ({ ...current, [payoutId]: bank }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load bank details.");
    } finally {
      setActingId("");
    }
  }

  return <section>
    <div className="mb-5 grid gap-3 sm:grid-cols-3">
      {[
        ["Awaiting decision", requestedCount],
        ["Processing", processingCount],
        ["Paid", paidCount],
      ].map(([label, count]) => <article key={label} className="card admin-metric-card p-4">
        <p className="text-sm text-[var(--text-2)]">{label}</p>
        <strong className="mt-1 block text-2xl">{count}</strong>
      </article>)}
    </div>
    <div className="card mb-5 flex flex-wrap items-end justify-between gap-3 p-4">
      <label className="w-full max-w-xs text-sm font-bold">Filter by status
        <select className="field mt-1" value={filter} onChange={(event) => setFilter(event.target.value as (typeof statuses)[number])}>
          {statuses.map((status) => <option key={status} value={status}>{status === "all" ? "All payout statuses" : status.replaceAll("_", " ")}</option>)}
        </select>
      </label>
      <button className="btn btn-secondary" type="button" disabled={loading} onClick={() => void reload()}>{loading ? "Refreshing…" : "Refresh history"}</button>
    </div>
    {error && <p role="alert" className="mb-4 rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]">{error}</p>}
    {loading ? <p className="card p-5">Loading payout history…</p> : visiblePayouts.length ? <div className="grid gap-3">
      {visiblePayouts.map((payout) => <article key={`${payout.payoutType}:${payout.id}`} className="card grid gap-4 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-extrabold">{payout.recipientName}</h2>
              <span className="rounded-full bg-[#edf2ff] px-3 py-1 text-xs font-bold capitalize text-[#24449f]">{payout.payoutType}</span>
              <span className={`rounded-full px-3 py-1 text-xs font-bold capitalize ${statusStyle(payout.status)}`}>{payout.status.replaceAll("_", " ")}</span>
            </div>
            <p className="mt-1 text-xl font-black">{zar(payout.amount_cents)}</p>
            {payout.accountName && <p className="text-sm text-[var(--text-2)]">Account holder: {payout.accountName}</p>}
          </div>
          <p className="text-right text-xs text-[var(--text-2)]">Request {payout.id.slice(0, 8).toUpperCase()}</p>
        </div>

        <dl className="grid gap-3 rounded-xl bg-[var(--bg)] p-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
          <div><dt className="text-[var(--text-2)]">Requested</dt><dd className="font-semibold">{dateLabel(payout.requested_at)}</dd></div>
          <div><dt className="text-[var(--text-2)]">Payment method</dt><dd className="font-semibold capitalize">{payout.method.replaceAll("_", " ")}</dd></div>
          <div><dt className="text-[var(--text-2)]">Reference</dt><dd className="break-all font-mono text-xs font-semibold">{payout.reference ?? "Not recorded"}</dd></div>
          <div><dt className="text-[var(--text-2)]">Paid at</dt><dd className="font-semibold">{dateLabel(payout.paid_at)}</dd></div>
          <div><dt className="text-[var(--text-2)]">Processed at</dt><dd className="font-semibold">{dateLabel(payout.processed_at)}</dd></div>
          <div><dt className="text-[var(--text-2)]">Processed by</dt><dd className="font-semibold">{payout.processedBy ?? "Not processed"}</dd></div>
          <div><dt className="text-[var(--text-2)]">Paystack transfer</dt><dd className="font-semibold">
            {payout.method !== "paystack" || !payout.transfer_code
              ? "No Paystack transfer recorded"
              : payout.paystack_status
                ? <span className={`rounded-full px-2.5 py-1 text-xs font-bold capitalize ${statusStyle(payout.paystack_status)}`}>{payout.paystack_status}</span>
                : "Status not checked"}
          </dd></div>
          {payout.transfer_code && <div><dt className="text-[var(--text-2)]">Paystack transfer code</dt><dd className="break-all font-mono text-xs font-semibold">{payout.transfer_code}</dd></div>}
          {payout.paystack_checked_at && <div><dt className="text-[var(--text-2)]">Paystack last checked</dt><dd className="font-semibold">{dateLabel(payout.paystack_checked_at)}</dd></div>}
        </dl>

        {bankDetails[payout.id] && <dl className="grid gap-2 rounded-xl border border-[var(--border)] p-3 text-sm sm:grid-cols-2">
          <div><dt className="text-[var(--text-2)]">Bank</dt><dd className="font-bold">{bankDetails[payout.id].bankName}</dd></div>
          <div><dt className="text-[var(--text-2)]">Account type</dt><dd className="font-bold">{bankDetails[payout.id].accountType ?? "Not provided"}</dd></div>
          <div><dt className="text-[var(--text-2)]">Account holder</dt><dd className="font-bold">{bankDetails[payout.id].accountHolder}</dd></div>
          <div><dt className="text-[var(--text-2)]">Account number</dt><dd className="font-mono font-bold">{bankDetails[payout.id].accountNumber}</dd></div>
          <div><dt className="text-[var(--text-2)]">Branch code</dt><dd className="font-mono font-bold">{bankDetails[payout.id].branchCode}</dd></div>
        </dl>}

        <div className="flex flex-wrap gap-2">
          {payout.payoutType === "vendor" && payout.status === "requested" && <button className="btn btn-secondary" type="button" disabled={actingId === payout.id} onClick={() => void showBankDetails(payout.id)}>
            {actingId === payout.id && !bankDetails[payout.id] ? "Loading bank details…" : bankDetails[payout.id] ? "Refresh bank details" : "Show bank details"}
          </button>}
          {payout.method === "paystack" && payout.transfer_code && <button className="btn btn-secondary" type="button" disabled={actingId === payout.id} onClick={() => void checkPaystack(payout)}>
            {actingId === payout.id ? "Checking…" : "Check Paystack status"}
          </button>}
          {payout.status === "requested" && <>
            <button className="btn btn-primary" type="button" disabled={actingId === payout.id} onClick={() => void action(payout, "paid")}>Record as paid</button>
            <button className="btn btn-light" type="button" disabled={actingId === payout.id} onClick={() => void action(payout, "failed")}>Mark failed</button>
          </>}
        </div>
      </article>)}
    </div> : <p className="card p-5 text-[var(--text-2)]">{filter === "all" ? "No payout requests have been made." : `No ${filter.replaceAll("_", " ")} payout requests.`}</p>}
  </section>;
}
