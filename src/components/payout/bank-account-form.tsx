"use client";

import { useEffect, useState } from "react";
import { SOUTH_AFRICAN_ACCOUNT_TYPES } from "@/lib/vendor-banking";
import { Loader } from "@/components/ui/loader";

type Bank = { name: string; code: string };
type Props = { endpoint: "/api/driver/bank" | "/api/vendor/settings/bank"; title?: string; onSaved?: () => void | Promise<void> };

export function BankAccountForm({ endpoint, title = "Payout bank account", onSaved }: Props) {
  const [banks, setBanks] = useState<Bank[]>([]);
  const [form, setForm] = useState({ bankName: "", bankCode: "", accountType: "", accountHolder: "", accountNumber: "", branchCode: "", accountLast4: "" });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    void Promise.all([
      fetch("/api/payments/banks", { cache: "no-store" }).then(async (response) => {
        const result = await response.json() as { banks?: Bank[]; error?: string };
        if (!response.ok) throw new Error(result.error ?? "Could not load banks.");
        if (active) setBanks(result.banks ?? []);
      }),
      fetch(endpoint, { cache: "no-store" }).then(async (response) => {
        const result = await response.json() as { bank?: { bankName: string; bankCode: string; accountType: string; accountHolder: string; branchCode: string; accountLast4: string } | null; error?: string };
        if (!response.ok) throw new Error(result.error ?? "Could not load bank details.");
        if (active && result.bank) setForm((current) => ({ ...current, ...result.bank, accountNumber: "" }));
      }),
    ]).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : "Could not load payout settings.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [endpoint]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bankName: form.bankName,
          bankCode: form.bankCode,
          accountType: form.accountType,
          accountHolder: form.accountHolder,
          accountNumber: form.accountNumber,
          branchCode: form.branchCode,
        }),
      });
      const result = await response.json() as { error?: string; accountLast4?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not save payout bank details.");
      setForm((current) => ({ ...current, accountLast4: result.accountLast4 ?? current.accountNumber.slice(-4) }));
      setMessage("Bank details saved securely.");
      await onSaved?.();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save payout bank details.");
    } finally {
      setBusy(false);
    }
  }

  return <form className="card mt-5 space-y-4 p-5" onSubmit={(event) => void submit(event)}>
    <div><h2 className="font-bold">{title}</h2><p className="mt-1 text-sm text-[var(--text-2)]">Account numbers are encrypted at rest. Only the last four digits are shown after saving.</p></div>
    {form.accountLast4 && <p className="rounded-xl bg-[var(--success-bg)] p-3 text-sm text-[var(--success)]">Saved account ending in {form.accountLast4}.</p>}
    <label className="block text-sm font-semibold">Bank<select className="field mt-1" required value={form.bankCode} disabled={loading} onChange={(event) => {
      const bank = banks.find((candidate) => candidate.code === event.target.value);
      setForm((current) => ({ ...current, bankCode: bank?.code ?? "", bankName: bank?.name ?? "" }));
    }}><option value="">Choose your bank</option>{banks.map((bank) => <option key={bank.code} value={bank.code}>{bank.name}</option>)}</select></label>
    <label className="block text-sm font-semibold">Account type<select className="field mt-1" required value={form.accountType} onChange={(event) => setForm((current) => ({ ...current, accountType: event.target.value }))}><option value="">Choose account type</option>{SOUTH_AFRICAN_ACCOUNT_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}</select></label>
    <label className="block text-sm font-semibold">Account holder<input className="field mt-1" required minLength={2} maxLength={80} autoComplete="name" value={form.accountHolder} onChange={(event) => setForm((current) => ({ ...current, accountHolder: event.target.value }))} /></label>
    <label className="block text-sm font-semibold">Account number<input className="field mt-1" required type="password" inputMode="numeric" autoComplete="new-password" minLength={6} maxLength={20} value={form.accountNumber} onChange={(event) => setForm((current) => ({ ...current, accountNumber: event.target.value.replace(/\D/g, "").slice(0, 20) }))} /></label>
    <label className="block text-sm font-semibold">Branch code<input className="field mt-1" required inputMode="numeric" autoComplete="off" minLength={3} maxLength={10} value={form.branchCode} onChange={(event) => setForm((current) => ({ ...current, branchCode: event.target.value.replace(/\D/g, "").slice(0, 10) }))} /></label>
    {error && <p role="alert" className="rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]">{error}</p>}
    {message && <p role="status" className="rounded-xl bg-[var(--success-bg)] p-3 text-sm text-[var(--success)]">{message}</p>}
    <button aria-busy={busy || loading} data-loader={busy || loading ? "true" : undefined} className="btn btn-primary w-full" disabled={busy || loading}>
      {busy || loading ? <Loader size={24} label={busy ? "Saving…" : "Loading bank details…"} className="fm-loader--button" /> : "Save bank details"}
    </button>
  </form>;
}
