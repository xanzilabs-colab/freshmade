"use client";

import { useState } from "react";

export function MockAdPayButton({ reference }: { reference: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function pay(outcome: "paid" | "failed") {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/mock-ad-payment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reference, outcome }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Payment could not be completed.");
      window.location.assign("/vendor/promotions");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Payment could not be completed.");
      setBusy(false);
    }
  }

  return <>
    <div className="grid gap-3">
      <button type="button" className="btn btn-primary w-full" disabled={busy} onClick={() => void pay("paid")}>{busy ? "Confirming…" : "Simulate successful payment"}</button>
      <button type="button" className="btn btn-secondary w-full" disabled={busy} onClick={() => void pay("failed")}>Simulate failed payment</button>
    </div>
    {error && <p role="alert" className="mt-3 text-sm text-[var(--danger)]">{error}</p>}
  </>;
}
