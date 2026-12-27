"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { PushSubscribe } from "@/components/customer/push-subscribe";
import { LocationPermissionSettings } from "@/components/permissions/app-permissions";
import { Loader } from "@/components/ui/loader";
import { clearClientReadCache } from "@/lib/client-read-cache";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { deleteFirebaseWebPushTokenOnSignOut } from "@/lib/firebase-web-push-client";

type Preferences = {
  phone_e164: string | null;
  phone_verified: boolean;
  whatsappLinked: boolean;
  whatsappUpdates: boolean;
};

export function AdminAccount() {
  const router = useRouter();
  const [preferences, setPreferences] = useState<Preferences | null>(null);
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [changeNumber, setChangeNumber] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [whatsappUrl, setWhatsappUrl] = useState("");

  const loadPreferences = useCallback(async () => {
    const response = await fetch("/api/admin/account/notifications", { cache: "no-store" });
    const body = await response.json() as Preferences & { error?: string };
    if (!response.ok) throw new Error(body.error ?? "Could not load admin notification settings.");
    setPreferences(body);
    if (body.phone_e164) setPhone(body.phone_e164);
  }, []);

  useEffect(() => {
    void loadPreferences().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load admin notification settings."))
      .finally(() => setLoading(false));
  }, [loadPreferences]);

  async function requestCode() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/account/whatsapp/request-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone }),
      });
      const body = await response.json() as { phone?: string; message?: string; error?: string; code?: string; whatsappUrl?: string };
      if (!response.ok) {
        if (body.code === "whatsapp_window_closed" && body.whatsappUrl) {
          setWhatsappUrl(body.whatsappUrl);
          setMessage("The 24-hour WhatsApp window is closed. Message Fetcha, then return and request a new code.");
          return;
        }
        throw new Error(body.error ?? "Could not send the WhatsApp verification code.");
      }
      if (!body.phone) throw new Error("Could not send the WhatsApp verification code.");
      setWhatsappUrl("");
      setPhone(body.phone);
      setCode("");
      setCodeSent(true);
      setMessage(body.message ?? "A verification code has been sent to WhatsApp.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not send the WhatsApp verification code.");
    } finally {
      setBusy(false);
    }
  }

  async function verifyCode() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/account/whatsapp/verify-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, code }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not verify this WhatsApp number.");
      setCodeSent(false);
      setWhatsappUrl("");
      setChangeNumber(false);
      setCode("");
      setMessage("WhatsApp is linked. Turn on WhatsApp alerts below to receive admin updates.");
      await loadPreferences();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not verify this WhatsApp number.");
    } finally {
      setBusy(false);
    }
  }

  async function toggleWhatsapp() {
    if (!preferences?.whatsappLinked) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/account/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ whatsappUpdates: !preferences.whatsappUpdates }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not update WhatsApp alerts.");
      await loadPreferences();
      setMessage("WhatsApp alert settings saved.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update WhatsApp alerts.");
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    setSigningOut(true);
    setError("");
    try {
      await deleteFirebaseWebPushTokenOnSignOut();
      const { error: signOutError } = await supabaseBrowser().auth.signOut();
      if (signOutError) throw signOutError;
      clearClientReadCache();
      router.replace("/admin/login");
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not sign out.");
      setSigningOut(false);
    }
  }

  const showLinkForm = !preferences?.whatsappLinked || changeNumber;

  return <section className="grid gap-4 lg:grid-cols-2">
    {error && <p className="card lg:col-span-2" role="alert">{error}</p>}
    {message && <p className="card lg:col-span-2" role="status">{message}</p>}

    <article className="card admin-account-panel">
      <h2>Device permissions</h2>
      <p>Manage location access and browser notifications for this admin device.</p>
      <LocationPermissionSettings app="admin" embedded />
      <PushSubscribe app="admin" embedded />
    </article>

    <article className="card admin-account-panel">
      <h2>WhatsApp alerts</h2>
      <p>Verify your admin WhatsApp number to receive support and operations alerts.</p>
      {loading ? <Loader size={48} label="Loading WhatsApp settings…" className="fm-loader--block" /> : <>
        <p className="mt-4 text-sm font-bold">{preferences?.whatsappLinked ? `Linked: ${preferences.phone_e164}` : "No verified WhatsApp number is linked."}</p>
        {showLinkForm && <div className="mt-4 grid gap-3">
          <label className="text-sm font-bold">WhatsApp number
            <input className="field" type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+27821234567" />
          </label>
          {codeSent && <label className="text-sm font-bold">6-digit verification code
            <input className="field" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} />
          </label>}
          {whatsappUrl && <a className="btn btn-secondary" href={whatsappUrl} target="_blank" rel="noopener noreferrer">Open WhatsApp</a>}
          {codeSent
            ? <div className="flex flex-wrap gap-2">
              <button className="btn btn-primary" type="button" disabled={busy || code.length !== 6} onClick={() => void verifyCode()}>{busy ? "Verifying…" : "Verify WhatsApp"}</button>
              <button className="btn btn-secondary" type="button" disabled={busy} onClick={() => void requestCode()}>Resend code</button>
            </div>
            : <button className="btn btn-primary" type="button" disabled={busy || phone.trim().length < 5} onClick={() => void requestCode()}>{busy ? "Sending code…" : "Send verification code"}</button>}
        </div>}
        {preferences?.whatsappLinked && <div className="mt-4 grid gap-2">
          <button className="btn btn-secondary w-full" type="button" disabled={busy} onClick={() => void toggleWhatsapp()}>
            {busy ? "Saving…" : preferences.whatsappUpdates ? "Turn off WhatsApp alerts" : "Turn on WhatsApp alerts"}
          </button>
          {!changeNumber && <button className="btn btn-light w-full" type="button" disabled={busy} onClick={() => { setChangeNumber(true); setCodeSent(false); setMessage(""); }}>
            Change linked number
          </button>}
        </div>}
      </>}
      <p className="mt-4 text-xs text-[var(--text-2)]">Verification codes are sent during WhatsApp’s 24-hour conversation window. If it has closed, message Fetcha first and then request a new code. Browser alerts and the live admin inbox remain available independently.</p>
    </article>

    <article className="card admin-account-panel">
      <h2>Live admin updates</h2>
      <p>Orders and support inbox changes refresh automatically while their pages are open. Browser alerts notify this device when push is enabled.</p>
      <span className="admin-live-status">Live updates enabled</span>
    </article>

    <article className="card admin-account-panel">
      <h2>Admin session</h2>
      <p>Sign out of the admin portal on this device.</p>
      <button className="btn btn-secondary mt-4" type="button" aria-busy={signingOut} disabled={signingOut} onClick={() => void signOut()}>
        {signingOut ? "Signing out…" : "Sign out"}
      </button>
    </article>
  </section>;
}
