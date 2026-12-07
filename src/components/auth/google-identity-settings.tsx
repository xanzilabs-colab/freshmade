"use client";

import { useEffect, useState } from "react";
import { startGoogleAuth, type GoogleApp } from "@/lib/supabase/google";
import { supabaseBrowser } from "@/lib/supabase/browser";

export function GoogleIdentitySettings({ app }: { app: Exclude<GoogleApp, "customer"> }) {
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

  async function connect() {
    setBusy(true);
    setError("");
    try {
      await startGoogleAuth(app, true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not connect Google sign-in.");
      setBusy(false);
    }
  }

  return <section className="card mt-4 p-5">
    <h2 className="font-bold">Google sign-in</h2>
    <p className="mt-1 text-sm text-[var(--text-2)]">{connected ? "Google is connected to this account." : "Connect Google to sign in without a WhatsApp code or password."}</p>
    {error && <p role="alert" className="mt-3 text-sm text-[var(--danger)]">{error}</p>}
    {!connected && <button type="button" className="btn btn-primary mt-4" disabled={busy} onClick={() => void connect()}>{busy ? "Connecting…" : "Connect Google"}</button>}
  </section>;
}
