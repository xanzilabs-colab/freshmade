"use client";

import { useState } from "react";

export function MockWalletPayButton({ reference }: { reference: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function pay(outcome: "paid" | "failed") {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/mock-pay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ walletReference: reference, outcome }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Demo deposit could not be completed.");
      window.location.assign(`/account/wallet?deposit=${outcome === "paid" ? "paid" : "failed"}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Demo deposit could not be completed.");
      setBusy(false);
    }
  }

  return <>
    <div className="grid gap-3">
      <button className="btn btn-primary w-full" disabled={busy} onClick={() => void pay("paid")}>{busy ? "Confirming demo…" : "Simulate successful demo payment"}</button>
      <button className="btn btn-secondary w-full" disabled={busy} onClick={() => void pay("failed")}>Simulate failed demo payment</button>
    </div>
    {error && <p role="alert" className="mt-3 text-sm text-[var(--danger)]">{error}</p>}
  </>;
}
