"use client";

import Link from "next/link";
import { useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";

export function CustomerSignIn() {
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(`/api/customer/auth/${sent ? "verify-code" : "request-code"}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sent ? { phone, code } : { phone }),
      });
      const result = await response.json() as { error?: string; message?: string; verified?: boolean };
      if (!response.ok) throw new Error(result.error ?? "Could not continue.");
      if (sent && result.verified) window.location.assign("/orders");
      else { setSent(true); setMessage(result.message ?? "If this number is verified, a code is on its way."); }
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not continue."); }
    finally { setBusy(false); }
  }
  async function google() {
    setBusy(true);
    setError("");
    const supabase = supabaseBrowser();
    const { data } = await supabase.auth.getSession();
    const options = { redirectTo: `${window.location.origin}/orders` };
    const result = data.session?.user.is_anonymous
      ? await supabase.auth.linkIdentity({ provider: "google", options })
      : await supabase.auth.signInWithOAuth({ provider: "google", options });
    if (result.error) { setError("Google sign-in could not be started. Please try WhatsApp code sign-in."); setBusy(false); }
  }
  return <main className="mx-auto min-h-screen max-w-xl px-4 py-8 pb-24"><Link className="font-bold text-[var(--primary-700)]" href="/account">← Account</Link><h1 className="my-7 text-3xl font-black">Keep your order history</h1><section className="card p-5"><button className="btn btn-secondary w-full" disabled={busy} onClick={() => void google()}>Continue with Google</button><div className="my-5 flex items-center gap-3 text-xs text-[var(--muted)]"><span className="h-px flex-1 bg-[var(--line)]" />OR WHATSAPP<span className="h-px flex-1 bg-[var(--line)]" /></div><form className="space-y-4" onSubmit={submit}><label className="block text-sm font-semibold">Verified WhatsApp number<input className="field mt-1" required type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="082 123 4567" /></label>{sent && <label className="block text-sm font-semibold">6-digit code<input className="field mt-1 text-center text-xl tracking-[.3em]" required autoComplete="one-time-code" inputMode="numeric" maxLength={6} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} /></label>}{message && <p className="text-sm text-[var(--text-2)]">{message}</p>}{error && <p className="text-sm text-[var(--danger)]" role="alert">{error}</p>}<button disabled={busy} className="btn btn-primary w-full">{busy ? "Please wait…" : sent ? "Verify and sign in" : "Send WhatsApp code"}</button></form></section></main>;
}
