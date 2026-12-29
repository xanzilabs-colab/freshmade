"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { deleteFirebaseWebPushTokenOnSignOut } from "@/lib/firebase-web-push-client";
import { usePolling } from "@/lib/polling/usePolling";
import { clearClientReadCache } from "@/lib/client-read-cache";
import { ensureCustomerSession } from "@/lib/customer-session";
import { startGoogleAuth } from "@/lib/supabase/google";
import { googleSignInEnabled } from "@/lib/google-sign-in";
import { whatsappAuthEnabled } from "@/lib/whatsapp-auth";
import { CustomerHeader, CustomerPageBack } from "./customer-header";

export function CustomerSignIn({ mode = "sign_in" }: { mode?: "sign_in" | "sign_up" }) {
  const isSignUp = mode === "sign_up";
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
  const [whatsappWindowUrl, setWhatsappWindowUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [busyAction, setBusyAction] = useState<"google" | "whatsapp" | "switch" | null>(null);
  const [needsSwitch, setNeedsSwitch] = useState(false);
  const [linkWhatsApp, setLinkWhatsApp] = useState(false);
  const exchangingLogin = useRef(false);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setLinkWhatsApp(params.get("link") === "whatsapp");
    if (params.has("oauth")) {
      setError(params.get("oauth") === "retry"
        ? "Your Google sign-in session expired before returning. Please try again in this browser."
        : "Google sign-in could not be completed. Please try again or choose another sign-in method.");
    }
    void fetch("/api/customer/session", { cache: "no-store" }).then(async (response) => {
      if (response.status === 401) return;
      if (!response.ok) throw new Error("Could not check the current account. Refresh and try again.");
      const result = await response.json() as { role: string | null };
      setNeedsSwitch(Boolean(result.role && result.role !== "customer"));
    }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not check the current account."));
  }, []);

  const pollStatus = useCallback(async (signal: AbortSignal) => {
    if (!pendingLogin) return;
    try {
      const response = await fetch(`/api/customer/auth/whatsapp/status?id=${encodeURIComponent(pendingLogin.id)}`, {
        cache: "no-store",
        signal,
      });
      const result = await response.json() as { status?: string; expiresAt?: string; error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not check WhatsApp login status.");
      if (signal.aborted) return;
      if (result.status === "completed" && !exchangingLogin.current) {
        exchangingLogin.current = true;
        const exchange = await fetch("/api/customer/auth/whatsapp/exchange", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pendingLoginId: pendingLogin.id }),
          signal,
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
      if (!signal.aborted) {
        setError(reason instanceof Error ? reason.message : "Could not check WhatsApp login status.");
        exchangingLogin.current = false;
      }
    }
  }, [pendingLogin]);

  usePolling(pollStatus, 2000, Boolean(pendingLogin) && !loginTimedOut && !loginFailed);

  useEffect(() => {
    if (!pendingLogin) return;
    const timer = window.setTimeout(() => setLoginTimedOut(true), 120_000);
    return () => window.clearTimeout(timer);
  }, [pendingLogin]);

  async function startWhatsAppLogin(mode: "new" | "returning") {
    setBusy(true);
    setBusyAction("whatsapp");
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
      setBusyAction(null);
    }
  }

  async function switchFromStaffAccount() {
    setBusy(true);
    setBusyAction("switch");
    setError("");
    setMessage("");
    try {
      await deleteFirebaseWebPushTokenOnSignOut();
      const { error: signOutError } = await supabaseBrowser().auth.signOut();
      if (signOutError) throw signOutError;
      clearClientReadCache({ preservePublic: true });
      window.location.assign("/account/sign-in?preserve=guest&select_account=1");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not switch accounts.");
    } finally {
      setBusy(false);
      setBusyAction(null);
    }
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setBusyAction("whatsapp");
    setError("");
    setMessage("");
    try {
      await ensureCustomerSession();
      const action = linkWhatsApp ? `link/${sent ? "verify-code" : "request-code"}` : sent ? "verify-code" : "request-code";
      const response = await fetch(`/api/customer/auth/${action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sent ? { phone, code } : { phone }),
      });
      const result = await response.json() as { error?: string; code?: string; message?: string; whatsappUrl?: string; verified?: boolean; requiresWhatsAppLogin?: boolean };
      if (!response.ok) {
        if (!sent && linkWhatsApp && result.code === "whatsapp_window_closed" && result.whatsappUrl) {
          setWhatsappWindowUrl(result.whatsappUrl);
          setMessage("The 24-hour WhatsApp window is closed. Message Fetcha, then return and request a new code.");
          return;
        }
        if (!sent && result.code === "whatsapp_window_closed") {
          await startWhatsAppLogin(linkWhatsApp ? "new" : "returning");
          return;
        }
        throw new Error(result.error ?? "Could not continue.");
      }
      setWhatsappWindowUrl("");
      if (sent && result.verified) window.location.assign(linkWhatsApp ? "/account/profile" : "/orders");
      else if (!linkWhatsApp && result.requiresWhatsAppLogin) await startWhatsAppLogin("new");
      else { setSent(true); setMessage(result.message ?? "Enter the 6-digit code sent to your WhatsApp."); }
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not continue."); }
    finally { setBusy(false); setBusyAction(null); }
  }
  async function google() {
    setBusy(true);
    setBusyAction("google");
    setError("");
    try {
      const supabase = supabaseBrowser();
      const { data, error } = await supabase.auth.getSession();
      if (error) throw error;
      if (data.session?.user.is_anonymous) {
        await deleteFirebaseWebPushTokenOnSignOut();
        const { error: signOutError } = await supabase.auth.signOut();
        if (signOutError) throw signOutError;
        clearClientReadCache({ preservePublic: true });
      }
      const selectAccount = new URLSearchParams(window.location.search).get("select_account") === "1";
      await startGoogleAuth("customer", false, selectAccount ? "select_account" : undefined);
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "Google sign-in could not be started.";
      setError(message);
      setBusy(false);
      setBusyAction(null);
    }
  }
  return <div className="customer-app">
    <CustomerHeader />
    <main className="cm-page cm-settings-page">
      <CustomerPageBack />
      <div className="cm-page-heading"><h1>{linkWhatsApp ? "Link WhatsApp" : isSignUp ? "Create your account" : "Sign in"}</h1></div>
      {isSignUp && <p className="cm-account-subtitle">Create a customer account with Google or WhatsApp.</p>}
      <section className="cm-settings-card cm-settings-form">
        {needsSwitch && <button type="button" className="cm-button cm-button--secondary w-full" aria-busy={busyAction === "switch"} disabled={busy} onClick={() => void switchFromStaffAccount()}>{busyAction === "switch" ? "Switching…" : "Sign out of staff account and continue"}</button>}
        {!linkWhatsApp && !pendingLogin && googleSignInEnabled() && <button type="button" className="cm-button cm-button--secondary w-full" aria-busy={busyAction === "google"} disabled={busy} onClick={() => void google()}>{busyAction === "google" ? "Connecting…" : isSignUp ? "Sign up with Google" : "Continue with Google"}</button>}
        {!linkWhatsApp && !pendingLogin && googleSignInEnabled() && whatsappAuthEnabled && <div className="cm-settings-divider">OR</div>}
        {pendingLogin ? <div className="cm-settings-form">
          <h2 className="font-bold">{loginTimedOut ? "Code expired" : loginFailed ? "Could not sign in" : "Continue in WhatsApp"}</h2>
          {(loginTimedOut || loginFailed) && <p className="cm-settings-note">{loginTimedOut ? "Start again to get a new code." : "Use the WhatsApp number linked to your account and try again."}</p>}
          {!loginTimedOut && !loginFailed && <a className="cm-button w-full" href={pendingLogin.waLink} target="_blank" rel="noreferrer">Open WhatsApp</a>}
          {!loginTimedOut && !loginFailed && <p className="cm-settings-note">Send the pre-filled message, then return here.</p>}
          {(loginTimedOut || loginFailed) && <button type="button" className="cm-button w-full" aria-busy={busyAction === "whatsapp"} disabled={busy} onClick={() => void startWhatsAppLogin(pendingLogin.mode)}>{busyAction === "whatsapp" ? "Please wait…" : "Try again"}</button>}
          <button type="button" className="cm-settings-inline" disabled={busy} onClick={() => { setPendingLogin(null); setLoginTimedOut(false); setLoginFailed(false); setError(""); }}>Use another method</button>
        </div> : whatsappAuthEnabled ? <form className="cm-settings-form" onSubmit={(event) => void submit(event)}>
          <label className="cm-form-field">WhatsApp number<input className="cm-input" required disabled={busy || sent} type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="082 123 4567" /></label>
          {sent && <>
            <label className="cm-form-field">6-digit code<input className="cm-input customer-sign-in-code" required disabled={busy} autoComplete="one-time-code" inputMode="numeric" maxLength={6} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} /></label>
            {message && <p className="cm-settings-note" role="status">{message}</p>}
          </>}
          {whatsappWindowUrl && <a className="cm-button w-full" href={whatsappWindowUrl} target="_blank" rel="noreferrer">Open WhatsApp</a>}
          <button aria-busy={busyAction === "whatsapp"} disabled={busy} className="cm-button">{busyAction === "whatsapp" ? "Please wait…" : sent ? "Verify and continue" : linkWhatsApp ? "Send WhatsApp code" : isSignUp ? "Sign up with WhatsApp" : "Continue with WhatsApp"}</button>
          {sent && <button type="button" className="cm-settings-inline" disabled={busy} onClick={() => { setSent(false); setCode(""); setMessage(""); setError(""); }}>Use another number</button>}
        </form> : null}
        {error && <p className="cm-form-error" role="alert">{error}</p>}
      </section>
      {!linkWhatsApp && <p className="mt-4 text-center text-sm text-[var(--fm-mute)]">
        {isSignUp ? "Already have an account?" : "New to Fetcha?"}{" "}
        <Link className="font-bold text-[var(--fm-teal-dark)] underline" href={isSignUp ? "/account/sign-in" : "/account/sign-up"}>
          {isSignUp ? "Sign in" : "Sign up as a customer"}
        </Link>
      </p>}
    </main>
  </div>;
}
