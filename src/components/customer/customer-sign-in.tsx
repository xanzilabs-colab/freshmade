"use client";

import { useEffect, useRef, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { clearClientReadCache } from "@/lib/client-read-cache";
import { ensureCustomerSession } from "@/lib/customer-session";
import { startGoogleAuth } from "@/lib/supabase/google";
import { whatsappAuthEnabled } from "@/lib/whatsapp-auth";
import { isMissingLoginCodeTemplateError } from "@/lib/whatsapp-login-fallback";
import { CustomerHeader, CustomerPageBack } from "./customer-header";

export function CustomerSignIn() {
  const [pendingLogin, setPendingLogin] = useState<{
    id: string;
    waLink: string;
    expiresAt: string;
    mode: "new" | "returning";
  } | null>(null);
  const [loginTimedOut, setLoginTimedOut] = useState(false);
  const [loginFailed, setLoginFailed] = useState(false);
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [preserveGuest, setPreserveGuest] = useState(false);
  const [whatsappMode, setWhatsappMode] = useState<"sign-in" | "link">("sign-in");
  const [needsSwitch, setNeedsSwitch] = useState(false);
  const exchangingLogin = useRef(false);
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

  useEffect(() => {
    if (!pendingLogin || loginTimedOut || loginFailed) return;
    let active = true;
    const supabase = supabaseBrowser();
    const pollStatus = async () => {
      try {
        const response = await fetch(`/api/customer/auth/whatsapp/status?id=${encodeURIComponent(pendingLogin.id)}`, { cache: "no-store" });
        const result = await response.json() as { status?: string; expiresAt?: string; error?: string };
        if (!response.ok) throw new Error(result.error ?? "Could not check WhatsApp login status.");
        if (!active) return;
        if (result.status === "completed" && !exchangingLogin.current) {
          exchangingLogin.current = true;
          const exchange = await fetch("/api/customer/auth/whatsapp/exchange", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ pendingLoginId: pendingLogin.id }),
          });
          const exchangeResult = await exchange.json() as { error?: string };
          if (!exchange.ok) throw new Error(exchangeResult.error ?? "Could not sign in to this customer account.");
          window.location.assign("/orders");
          return;
        }
        if (result.status === "failed") {
          setLoginFailed(true);
          return;
        }
        const expiry = result.expiresAt ? Date.parse(result.expiresAt) : Date.parse(pendingLogin.expiresAt);
        if (result.status === "expired" || expiry <= Date.now()) setLoginTimedOut(true);
      } catch (reason) {
        if (active) {
          setError(reason instanceof Error ? reason.message : "Could not check WhatsApp login status.");
          exchangingLogin.current = false;
        }
      }
    };

    const channel = supabase.channel(`pending-login-${pendingLogin.id}`)
      .on("postgres_changes", {
        event: "UPDATE",
        schema: "public",
        table: "pending_logins",
        filter: `id=eq.${pendingLogin.id}`,
      }, () => { void pollStatus(); })
      .subscribe();
    const interval = window.setInterval(() => { void pollStatus(); }, 2000);
    void pollStatus();

    return () => {
      active = false;
      window.clearInterval(interval);
      void supabase.removeChannel(channel);
    };
  }, [loginFailed, loginTimedOut, pendingLogin]);

  async function startWhatsAppLogin(mode: "new" | "returning") {
    setBusy(true);
    setError("");
    setMessage("");
    setLoginTimedOut(false);
    setLoginFailed(false);
    exchangingLogin.current = false;
    try {
      await ensureCustomerSession();
      const supabase = supabaseBrowser();
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      if (!session?.access_token) throw new Error("Your customer session expired. Refresh and try again.");
      let deviceId: string;
      try {
        deviceId = localStorage.getItem("freshmade-whatsapp-login-device") ?? crypto.randomUUID();
        localStorage.setItem("freshmade-whatsapp-login-device", deviceId);
      } catch {
        deviceId = crypto.randomUUID();
      }
      const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
      if (!supabaseUrl || !anonKey) throw new Error("Supabase is not configured.");
      const response = await fetch(`${supabaseUrl}/functions/v1/create-whatsapp-login`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          apikey: anonKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ deviceId }),
      });
      const result = await response.json() as { pendingLoginId?: string; waLink?: string; expiresAt?: string; error?: string };
      if (!response.ok || !result.pendingLoginId || !result.waLink || !result.expiresAt) {
        throw new Error(result.error ?? "Could not start WhatsApp login.");
      }
      setPendingLogin({ id: result.pendingLoginId, waLink: result.waLink, expiresAt: result.expiresAt, mode });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not start WhatsApp login.");
    } finally {
      setBusy(false);
    }
  }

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
      if (!response.ok) {
        if (whatsappMode === "sign-in" && !sent && isMissingLoginCodeTemplateError(result.error ?? "")) {
          await startWhatsAppLogin("returning");
          return;
        }
        throw new Error(result.error ?? "Could not continue.");
      }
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
        <div className="cm-settings-divider">WHATSAPP SIGN-IN</div>
        {pendingLogin ? <div className="cm-settings-form">
          <h2 className="font-bold">{loginTimedOut ? "Login timed out" : loginFailed ? "Login couldn’t be completed" : "Waiting for WhatsApp…"}</h2>
          <p className="cm-settings-note">{loginTimedOut
            ? "We didn’t receive your message in time. Start again to get a new, single-use code."
            : loginFailed
              ? "The WhatsApp message was received, but this number could not be linked to an eligible customer account. Start again and send the code from the WhatsApp number linked to your account."
              : pendingLogin.mode === "new"
              ? "Send the pre-filled message from the WhatsApp number you want to link."
              : "Send the pre-filled message from the WhatsApp number already linked to your account."}</p>
          {!loginTimedOut && !loginFailed && <a className="cm-button w-full" href={pendingLogin.waLink} target="_blank" rel="noreferrer">Open WhatsApp and send login code</a>}
          {!loginTimedOut && !loginFailed && <p className="cm-settings-note">This code expires in 10 minutes and can only be used once. Keep this page open while you send the message.</p>}
          {(loginTimedOut || loginFailed) && <button type="button" className="cm-button w-full" aria-busy={busy} disabled={busy} onClick={() => void startWhatsAppLogin(pendingLogin.mode)}>{busy ? "Starting…" : "Try again"}</button>}
          <button type="button" className="cm-settings-inline" disabled={busy} onClick={() => { setPendingLogin(null); setLoginTimedOut(false); setLoginFailed(false); setError(""); }}>Cancel</button>
        </div> : <div className="grid gap-3">
          <p className="cm-settings-note">No OTP template is needed. Send a one-time login code to FreshMade from your own WhatsApp account.</p>
          <button type="button" className="cm-button w-full" aria-busy={busy} disabled={busy} onClick={() => void startWhatsAppLogin("new")}>
            {busy ? "Starting…" : "First time here? Link WhatsApp"}
          </button>
          <button type="button" className="cm-button cm-button--secondary w-full" aria-busy={busy} disabled={busy} onClick={() => void startWhatsAppLogin("returning")}>
            {busy ? "Starting…" : "Already linked? Log in via WhatsApp"}
          </button>
        </div>}
        {error && <p className="cm-form-error" role="alert">{error}</p>}
        {whatsappAuthEnabled && !pendingLogin && <div className="cm-settings-form">
          <p className="cm-settings-note">Or receive a standard WhatsApp verification code.</p>
          <button type="button" className="cm-settings-inline text-center" disabled={busy} onClick={() => {
            setWhatsappMode((mode) => mode === "link" ? "sign-in" : "link");
            setSent(false);
            setCode("");
            setError("");
            setMessage("");
          }}>
            {whatsappMode === "link" ? "I already have an account — sign in instead" : "Link a new WhatsApp number"}
          </button>
          <form className="cm-settings-form" onSubmit={(event) => void submit(event)}>
            <label className="cm-form-field">{whatsappMode === "link" ? "WhatsApp number to link" : "Verified WhatsApp number"}<input className="cm-input" required disabled={busy} type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="082 123 4567" /></label>
            {sent && <label className="cm-form-field">6-digit code<input className="cm-input text-center text-xl tracking-[.3em]" required disabled={busy} autoComplete="one-time-code" inputMode="numeric" maxLength={6} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} /></label>}
            {message && <p className="cm-settings-note">{message}</p>}
            <button aria-busy={busy} disabled={busy} className="cm-button">{busy ? "Please wait…" : sent ? whatsappMode === "link" ? "Verify and link number" : "Verify and sign in" : "Send WhatsApp code"}</button>
          </form>
        </div>}
      </section>
    </main>
  </div>;
}
