"use client";

import { useState } from "react";

export function PayoutRequest({ audience = "vendor" }: { audience?: "vendor" | "driver" }) {
  const [amount, setAmount] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const endpoint = audience === "driver" ? "/api/driver/wallet" : "/api/vendor/wallet";
      const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ amountCents: Number(amount) }) });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not request a payout.");
      window.location.reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not request a payout.");
      setBusy(false);
    }
  }
  return <form onSubmit={submit} className="card mt-5 p-5"><h2 className="font-bold">Request a payout</h2><p className="mt-1 text-sm text-[var(--text-2)]">Payout requests are reviewed by the FreshMade team and sent to your saved bank account through Paystack.</p><label className="mt-4 block text-sm font-semibold">Amount in cents<input name="amountCents" className="field mt-1" type="number" min="5000" step="1" required value={amount} onChange={(event) => setAmount(event.target.value)} /></label><p className="mt-2 text-xs text-[var(--muted)]">R50 minimum. Enter 5000 for R50.</p>{error && <p role="alert" className="mt-3 text-sm text-[var(--danger)]">{error}</p>}<button aria-busy={busy} disabled={busy} className="btn btn-primary mt-4 w-full">{busy ? "Requesting…" : "Request payout"}</button></form>;
}
