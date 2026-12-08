"use client";

import { useState } from "react";
import { PasswordInput } from "@/components/auth/password-input";

export function ClaimForm({ token, businessName }: { token: string; businessName: string }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const response = await fetch(`/api/vendor/claim/${token}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: password || undefined }) });
    const result = await response.json() as { error?: string; claimed?: boolean };
    if (!response.ok) { setError(result.error ?? "Could not claim this business."); setBusy(false); return; }
    window.location.assign("/vendor");
  }
  return <form className="mt-5 space-y-4" onSubmit={submit}><label className="block text-sm font-semibold">Optional password (8+ characters)<PasswordInput className="field" wrapperClassName="mt-1" minLength={8} autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Leave blank to use WhatsApp codes" /></label>{error && <p role="alert" className="rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]">{error}</p>}<button disabled={busy} className="btn btn-primary w-full">{busy ? "Claiming…" : `Yes, claim ${businessName}`}</button></form>;
}
