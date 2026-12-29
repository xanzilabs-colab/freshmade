"use client";

import { useEffect, useState } from "react";
import { startGoogleAuth, type GoogleApp } from "@/lib/supabase/google";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { googleSignInEnabled } from "@/lib/google-sign-in";

export function GoogleIdentitySettings({ app }: { app: GoogleApp }) {
  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    void supabaseBrowser().auth.getUser().then(({ data, error: userError }) => {
      if (userError) {
        setError("Could not check connected sign-in methods.");
        return;
      }
      setConnected(Boolean(data.user?.identities?.some((identity) => identity.provider === "google")));
    }).catch(() => setError("Could not check connected sign-in methods."));
  }, []);

  if (!googleSignInEnabled()) return null;

  async function connect() {
    setBusy(true);
    setError("");
    try {
      await startGoogleAuth(app, true);
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "Could not connect Google sign-in.";
      setError(app === "customer" && /manual.*link.*disabled/i.test(message)
        ? "Google linking is unavailable right now. Try again later."
        : message);
      setBusy(false);
    }
  }

  if (app === "driver") {
    return <section className="driver-google-card" aria-labelledby="driver-google-heading">
      <div className="driver-google-header">
        <span className="driver-google-logo"><GoogleMark /></span>
        <div className="driver-google-title">
          <span>ACCOUNT ACCESS</span>
          <h2 id="driver-google-heading">Google sign-in</h2>
        </div>
        {connected && <span className="driver-google-status">Connected</span>}
      </div>
      <p className="driver-google-description">
        Link your Google account for a quicker, password-free way to access the driver app.
      </p>
      {error && <p role="alert" className="driver-google-error">{error}</p>}
      {!connected && <button
        type="button"
        className="driver-button driver-google-connect"
        aria-busy={busy}
        disabled={busy}
        onClick={() => void connect()}
      >
        <span className="driver-google-button-icon"><GoogleMark /></span>
        <span>{busy ? "Connecting your account…" : "Connect with Google"}</span>
        {!busy && <svg className="driver-google-arrow" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M5 12h14m-6-6 6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>}
      </button>}
      {connected && <p className="driver-google-confirmation">Your Google account is linked to your driver profile.</p>}
    </section>;
  }

  return <section className="card mt-4 p-5">
    <h2 className="font-bold">Google sign-in</h2>
    <p className="mt-1 text-sm text-[var(--text-2)]">{connected ? "Google is connected to this account." : app === "customer" ? "Keep this account and its order history when you connect Google." : "Connect Google to sign in without a WhatsApp code or password."}</p>
    {error && <p role="alert" className="mt-3 text-sm text-[var(--danger)]">{error}</p>}
    {!connected && <button type="button" aria-busy={busy} className="btn btn-primary mt-4" disabled={busy} onClick={() => void connect()}>{busy ? "Connecting…" : app === "customer" ? "Save account with Google" : "Connect Google"}</button>}
  </section>;
}

function GoogleMark() {
  return <svg viewBox="0 0 24 24" aria-hidden="true">
    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.09-1.92 3.28-4.75 3.28-8.09z" />
    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.15v2.84A11 11 0 0 0 12 23z" />
    <path fill="#FBBC05" d="M5.84 14.1a6.6 6.6 0 0 1 0-4.2V7.06H2.15a11 11 0 0 0 0 9.88l3.69-2.84z" />
    <path fill="#EA4335" d="M12 4.36c1.62 0 3.07.56 4.21 1.64l3.15-3.15C17.45 1.09 14.97 0 12 0a11 11 0 0 0-9.85 7.06L5.84 9.9C6.71 7.3 9.14 4.36 12 4.36z" />
  </svg>;
}
