"use client";

import { useEffect, useState } from "react";
import { zar } from "@/lib/money";

type Payout = { id: string; amount_cents: number; requested_at: string; vendors?: { business_name: string } | null };
type Bank = { bankName: string; accountType: string | null; accountHolder: string; accountNumber: string; branchCode: string };
export function AdminPayouts() {
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [bankDetails, setBankDetails] = useState<Record<string, Bank>>({});
  const [error, setError] = useState("");
  const [loadingBankId, setLoadingBankId] = useState("");
  const reload = () => fetch("/api/admin/payouts").then(async (response) => {
    const body = await response.json() as { payouts?: Payout[]; error?: string };
    if (!response.ok) throw new Error(body.error ?? "Could not load payouts.");
    setPayouts(body.payouts ?? []);
  }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load payouts."));
  useEffect(() => { void reload(); }, []);
  async function action(payoutId: string, action: "paid" | "failed") {
    const reference = action === "paid" ? window.prompt("Enter the EFT reference:") : undefined;
    if (action === "paid" && !reference) return;
    const response = await fetch("/api/admin/payouts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ payoutId, action, reference }) });
    const body = await response.json() as { error?: string };
    if (!response.ok) setError(body.error ?? "Could not update payout.");
    else await reload();
  }
  async function showBankDetails(payoutId: string) {
    setLoadingBankId(payoutId);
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
      setLoadingBankId("");
    }
  }
  return <section>{error && <p role="alert" className="mb-4 rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]">{error}</p>}{payouts.length ? <div className="space-y-3">{payouts.map((payout) => <article key={payout.id} className="card p-4"><div className="flex flex-wrap items-center justify-between gap-4"><div><h2 className="font-bold">{payout.vendors?.business_name ?? "Vendor payout"}</h2><p className="text-xl font-black">{zar(payout.amount_cents)}</p></div><div className="flex gap-2"><button className="btn btn-secondary" disabled={loadingBankId === payout.id} onClick={() => void showBankDetails(payout.id)}>{loadingBankId === payout.id ? "Loading…" : bankDetails[payout.id] ? "Refresh bank details" : "Show bank details"}</button><button className="btn btn-primary" onClick={() => void action(payout.id, "paid")}>Mark paid</button><button className="btn btn-secondary" onClick={() => void action(payout.id, "failed")}>Fail</button></div></div>{bankDetails[payout.id] && <dl className="mt-4 grid gap-2 rounded-xl bg-[var(--bg)] p-3 text-sm sm:grid-cols-2"><div><dt className="text-[var(--text-2)]">Bank</dt><dd className="font-bold">{bankDetails[payout.id].bankName}</dd></div><div><dt className="text-[var(--text-2)]">Account type</dt><dd className="font-bold">{bankDetails[payout.id].accountType ?? "Not provided"}</dd></div><div><dt className="text-[var(--text-2)]">Account holder</dt><dd className="font-bold">{bankDetails[payout.id].accountHolder}</dd></div><div><dt className="text-[var(--text-2)]">Account number</dt><dd className="font-mono font-bold">{bankDetails[payout.id].accountNumber}</dd></div><div><dt className="text-[var(--text-2)]">Branch code</dt><dd className="font-mono font-bold">{bankDetails[payout.id].branchCode}</dd></div></dl>}</article>)}</div> : <p className="card p-5 text-[var(--text-2)]">No payouts are waiting for approval.</p>}</section>;
}
