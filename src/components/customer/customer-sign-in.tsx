"use client";

import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { clearClientReadCache } from "@/lib/client-read-cache";
import { ensureCustomerSession } from "@/lib/customer-session";
import { startGoogleAuth } from "@/lib/supabase/google";
import { whatsappAuthEnabled } from "@/lib/whatsapp-auth";
import { CustomerHeader, CustomerPageBack } from "./customer-header";

export function CustomerSignIn() {
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [preserveGuest, setPreserveGuest] = useState(false);
  const [whatsappMode, setWhatsappMode] = useState<"sign-in" | "link">("sign-in");
  const [needsSwitch, setNeedsSwitch] = useState(false);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setPreserveGuest(params.get("preserve") === "guest");
    if (params.get("link") === "whatsapp") setWhatsappMode("link");
    if (params.has("oauth")) {
      setError("Google sign-in could not be completed. Check your Google account and try again.");
    }
    void fetch("/api/customer/session", { cache: "no-store" }).then(async (response) => {
      if (response.status === 401) return;
      if (!response.ok) throw new Error("Could not check the current account. Refresh and try again.");
      const result = await response.json() as { role: string | null };
      setNeedsSwitch(Boolean(result.role && result.role !== "customer"));
    }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not check the current account."));
  }, []);
  async function switchFromStaffAccount() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const { error: signOutError } = await supabaseBrowser().auth.signOut();
      if (signOutError) throw signOutError;
      clearClientReadCache();
      window.location.assign("/account/sign-in?preserve=guest");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not switch accounts.");
    } finally {
      setBusy(false);
    }
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await ensureCustomerSession();
      const action = whatsappMode === "link"
        ? `link/${sent ? "verify-code" : "request-code"}`
        : sent ? "verify-code" : "request-code";
      const response = await fetch(`/api/customer/auth/${action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sent ? { phone, code } : { phone }),
      });
      const result = await response.json() as { error?: string; message?: string; verified?: boolean };
      if (!response.ok) throw new Error(result.error ?? "Could not continue.");
      if (sent && result.verified) window.location.assign(whatsappMode === "link" ? "/account/profile" : "/orders");
      else { setSent(true); setMessage(result.message ?? "If this number is verified, a code is on its way."); }
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not continue."); }
    finally { setBusy(false); }
  }
  async function google(linkCurrentAccount: boolean) {
    setBusy(true);
    setError("");
    try {
      const supabase = supabaseBrowser();
      if (linkCurrentAccount) {
        await ensureCustomerSession();
        const { data, error } = await supabase.auth.getSession();
        if (error) throw error;
        if (!data.session?.user.is_anonymous) throw new Error("This account is already linked. Use Google sign-in instead.");
      } else {
        const { data, error } = await supabase.auth.getSession();
        if (error) throw error;
        if (data.session?.user.is_anonymous) {
          const { error: signOutError } = await supabase.auth.signOut();
          if (signOutError) throw signOutError;
          clearClientReadCache();
        }
      }
      await startGoogleAuth("customer", linkCurrentAccount);
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "Google sign-in could not be started.";
      const lowerMessage = message.toLowerCase();
      setError(linkCurrentAccount && lowerMessage.includes("manual") && lowerMessage.includes("link") && lowerMessage.includes("disabled")
        ? "Google linking is disabled in this Supabase project. Enable manual identity linking in Supabase Auth settings, then try again."
        : message);
      setBusy(false);
    }
  }
  return <div className="customer-app">
    <CustomerHeader />
    <main className="cm-page cm-settings-page">
      <CustomerPageBack />
      <div className="cm-page-heading"><p className="cm-eyebrow">KEEP YOUR ORDERS</p><h1>Save your account</h1><p>Recover your order history when you change phones.</p></div>
      <section className="cm-settings-card cm-settings-form">
        {needsSwitch &&         <button type="button" className="cm-button cm-button--secondary w-full" aria-busy={busy} disabled={busy} onClick={() => void switchFromStaffAccount()}>Sign out of staff account and continue</button>}
        {!preserveGuest && <button type="button" className="cm-button cm-button--secondary w-full" aria-busy={busy} disabled={busy} onClick={() => void google(false)}>{busy ? "Connecting to Google…" : "Continue with Google"}</button>}
        <button type="button" className="cm-button cm-button--secondary w-full" aria-busy={busy} disabled={busy} onClick={() => void google(true)}>{busy ? "Connecting to Google…" : "Link Google to this guest account"}</button>
        {preserveGuest && <p className="cm-settings-note">Link Google to keep orders from this guest session and return to your saved cart. WhatsApp sign-in is for an account you have already saved.</p>}
        <div className="cm-settings-divider">OR WHATSAPP</div>
        <button type="button" className="cm-settings-inline text-center" disabled={!whatsappAuthEnabled || busy} onClick={() => {
          setWhatsappMode((mode) => mode === "link" ? "sign-in" : "link");
          setSent(false);
          setCode("");
          setError("");
          setMessage("");
        }}>
          {whatsappMode === "link" ? "I already have an account — sign in instead" : "Link a new WhatsApp number to this account"}
        </button>
        {!whatsappAuthEnabled && <p className="cm-settings-note" role="status">WhatsApp verification and number linking are temporarily disabled while the login template is awaiting Meta approval. Use Google sign-in for now.</p>}
        {whatsappMode === "link" && <p className="cm-settings-note">We’ll verify that you own this number and attach it to the account you’re currently using.</p>}
        <form className="cm-settings-form" onSubmit={(event) => void submit(event)}>
          <label className="cm-form-field">{whatsappMode === "link" ? "WhatsApp number to link" : "Verified WhatsApp number"}<input className="cm-input" required disabled={!whatsappAuthEnabled || busy} type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="082 123 4567" /></label>
          {sent && <label className="cm-form-field">6-digit code<input className="cm-input text-center text-xl tracking-[.3em]" required disabled={!whatsappAuthEnabled || busy} autoComplete="one-time-code" inputMode="numeric" maxLength={6} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} /></label>}
          {message && <p className="cm-settings-note">{message}</p>}
          {error && <p className="cm-form-error" role="alert">{error}</p>}
          <button aria-busy={busy} disabled={!whatsappAuthEnabled || busy} className="cm-button">{!whatsappAuthEnabled ? "WhatsApp verification unavailable" : busy ? "Please wait…" : sent ? whatsappMode === "link" ? "Verify and link number" : "Verify and sign in" : "Send WhatsApp code"}</button>
        </form>
      </section>
    </main>
  </div>;
}
