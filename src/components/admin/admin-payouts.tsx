"use client";

import { useEffect, useMemo, useState } from "react";
import { zar } from "@/lib/money";
import { Loader } from "@/components/ui/loader";

type Payout = {
  id: string;
  user_id: string;
  user_role: "vendor" | "driver";
  recipientName: string;
  amount: number;
  status: "pending" | "approved" | "completed";
  bank_name: string;
  account_holder_name: string;
  account_number: string;
  branch_code: string | null;
  eft_reference: string | null;
  created_at: string;
  approved_at: string | null;
  completed_at: string | null;
};

const statuses = ["all", "pending", "approved", "completed"] as const;
const roles = ["all", "vendor", "driver"] as const;

function dateLabel(value: string | null) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en-ZA", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

async function copy(value: string) {
  await navigator.clipboard.writeText(value);
}

export function AdminPayouts() {
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [status, setStatus] = useState<(typeof statuses)[number]>("all");
  const [role, setRole] = useState<(typeof roles)[number]>("all");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [actingId, setActingId] = useState("");

  async function load() {
    setLoading(true);
    try {
      const response = await fetch("/api/admin/payouts", { cache: "no-store" });
      const body = await response.json() as { payouts?: Payout[]; error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not load payouts.");
      setPayouts(body.payouts ?? []);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load payouts.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, []);

  const visible = useMemo(() => payouts.filter((payout) =>
    (status === "all" || payout.status === status) && (role === "all" || payout.user_role === role)
  ), [payouts, role, status]);

  async function updateStatus(payout: Payout, nextStatus: Payout["status"]) {
    setActingId(payout.id);
    setError("");
    try {
      const response = await fetch("/api/admin/payouts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ payoutId: payout.id, status: nextStatus }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not update payout.");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update payout.");
    } finally {
      setActingId("");
    }
  }

  const pendingCount = payouts.filter((payout) => payout.status === "pending").length;

  return <section>
    <div className="mb-5 grid gap-3 sm:grid-cols-3">
      {[["Pending", pendingCount], ["Approved", payouts.filter((payout) => payout.status === "approved").length], ["Completed", payouts.filter((payout) => payout.status === "completed").length]].map(([label, count]) =>
        <article key={label} className="card admin-metric-card p-4"><p className="text-sm text-[var(--text-2)]">{label}</p><strong className="mt-1 block text-2xl">{count}</strong></article>
      )}
    </div>
    <div className="card mb-5 flex flex-wrap gap-3 p-4">
      <label className="text-sm font-bold">Status<select className="field mt-1" value={status} onChange={(event) => setStatus(event.target.value as typeof status)}>{statuses.map((item) => <option key={item} value={item}>{item === "all" ? "All" : item[0].toUpperCase() + item.slice(1)}</option>)}</select></label>
      <label className="text-sm font-bold">Role<select className="field mt-1" value={role} onChange={(event) => setRole(event.target.value as typeof role)}>{roles.map((item) => <option key={item} value={item}>{item === "all" ? "All" : item[0].toUpperCase() + item.slice(1)}</option>)}</select></label>
      <button type="button" className="btn btn-secondary self-end" disabled={loading} onClick={() => void load()}>{loading ? "Refreshing…" : "Refresh"}</button>
    </div>
    {error && <p role="alert" className="mb-4 rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]">{error}</p>}
    {loading ? <div className="card p-5"><Loader size={48} label="Loading payouts…" className="fm-loader--block" /></div> : visible.length ? <div className="grid gap-3">
      {visible.map((payout) => <article key={payout.id} className="card p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><div className="flex items-center gap-2"><h2 className="text-lg font-extrabold">{payout.recipientName}</h2><span className="rounded-full bg-[#92DCCF] px-3 py-1 text-xs font-bold capitalize text-[#2D6762]">{payout.user_role}</span></div><p className="mt-1 text-2xl font-black">{zar(Math.round(Number(payout.amount) * 100))}</p></div>
          <label className="text-xs font-bold text-[var(--text-2)]">Status<select className="field mt-1 min-w-36" value={payout.status} disabled={actingId === payout.id} onChange={(event) => void updateStatus(payout, event.target.value as Payout["status"])}>{statuses.slice(1).map((item) => <option key={item} value={item}>{item[0].toUpperCase() + item.slice(1)}</option>)}</select></label>
        </div>
        <dl className="mt-4 grid gap-3 rounded-xl bg-[var(--bg)] p-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div><dt className="text-[var(--text-2)]">Bank</dt><dd className="font-bold">{payout.bank_name}</dd></div>
          <div><dt className="text-[var(--text-2)]">Account holder</dt><dd className="font-bold">{payout.account_holder_name}</dd></div>
          <div><dt className="text-[var(--text-2)]">Account number</dt><dd className="flex items-center gap-2 font-mono font-bold">{payout.account_number}<button type="button" className="text-xs underline" onClick={() => void copy(payout.account_number)}>Copy</button></dd></div>
          <div><dt className="text-[var(--text-2)]">Branch code</dt><dd className="font-mono font-bold">{payout.branch_code ?? "—"}</dd></div>
          <div><dt className="text-[var(--text-2)]">Requested</dt><dd>{dateLabel(payout.created_at)}</dd></div>
          <div><dt className="text-[var(--text-2)]">Transfer initiated</dt><dd>{dateLabel(payout.approved_at)}</dd></div>
          <div><dt className="text-[var(--text-2)]">Reflected</dt><dd>{dateLabel(payout.completed_at)}</dd></div>
          <div><dt className="text-[var(--text-2)]">EFT reference</dt><dd className="break-all">{payout.eft_reference ?? "—"}</dd></div>
        </dl>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" className="btn btn-secondary" disabled={actingId === payout.id} onClick={() => void copy(Number(payout.amount).toFixed(2))}>Copy amount</button>
          {payout.status === "pending" && <button type="button" className="btn btn-primary" disabled={actingId === payout.id} onClick={() => void updateStatus(payout, "approved")}>Approve (Transfer Initiated)</button>}
          {payout.status === "approved" && <button type="button" className="btn btn-primary" disabled={actingId === payout.id} onClick={() => void updateStatus(payout, "completed")}>Mark Completed</button>}
        </div>
      </article>)}
    </div> : <p className="card p-5 text-[var(--text-2)]">No payouts match these filters.</p>}
  </section>;
}
