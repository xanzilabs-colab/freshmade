"use client";

import { useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { ensureCustomerSession } from "@/lib/customer-session";
import { CustomerHeader } from "./customer-header";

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
      await ensureCustomerSession();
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
    try {
      await ensureCustomerSession();
      const supabase = supabaseBrowser();
      const { data } = await supabase.auth.getSession();
      const options = { redirectTo: `${window.location.origin}/orders` };
      const result = data.session?.user.is_anonymous
        ? await supabase.auth.linkIdentity({ provider: "google", options })
        : await supabase.auth.signInWithOAuth({ provider: "google", options });
      if (result.error) throw result.error;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Google sign-in could not be started. Please try WhatsApp code sign-in.");
      setBusy(false);
    }
  }
  return <div className="customer-app">
    <CustomerHeader backHref="/account" backLabel="Account" />
    <main className="cm-page cm-settings-page">
      <div className="cm-page-heading"><p className="cm-eyebrow">KEEP YOUR ORDERS</p><h1>Save your account</h1><p>Recover your order history when you change phones.</p></div>
      <section className="cm-settings-card cm-settings-form">
        <button className="cm-button cm-button--secondary w-full" disabled={busy} onClick={() => void google()}>Continue with Google</button>
        <div className="cm-settings-divider">OR WHATSAPP</div>
        <form className="cm-settings-form" onSubmit={(event) => void submit(event)}>
          <label className="cm-form-field">Verified WhatsApp number<input className="cm-input" required type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="082 123 4567" /></label>
          {sent && <label className="cm-form-field">6-digit code<input className="cm-input text-center text-xl tracking-[.3em]" required autoComplete="one-time-code" inputMode="numeric" maxLength={6} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} /></label>}
          {message && <p className="cm-settings-note">{message}</p>}
          {error && <p className="cm-form-error" role="alert">{error}</p>}
          <button disabled={busy} className="cm-button">{busy ? "Please wait…" : sent ? "Verify and sign in" : "Send WhatsApp code"}</button>
        </form>
      </section>
    </main>
  </div>;
}
