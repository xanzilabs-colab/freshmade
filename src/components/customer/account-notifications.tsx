"use client";

import { useEffect, useState } from "react";
import { PushSubscribe } from "./push-subscribe";
import { ensureCustomerSession } from "@/lib/customer-session";
import { CustomerHeader, CustomerPageBack } from "./customer-header";
import { LocationPermissionSettings } from "@/components/permissions/app-permissions";

type Preferences = { pushEnabled: boolean; whatsappLinked: boolean; whatsappUpdates: boolean };

export function AccountNotifications() {
  const [preferences, setPreferences] = useState<Preferences | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    await ensureCustomerSession();
    const response = await fetch("/api/account/notifications");
    const body = await response.json() as Preferences & { error?: string };
    if (!response.ok) throw new Error(body.error ?? "Could not load notification settings.");
    setPreferences(body);
  }

  useEffect(() => {
    void load().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load notification settings."));
  }, []);

  async function toggleWhatsapp() {
    if (!preferences) return;
    setBusy(true);
    setError("");
    try {
      await ensureCustomerSession();
      const response = await fetch("/api/account/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ whatsappUpdates: !preferences.whatsappUpdates }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not update WhatsApp settings.");
      await load();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not update WhatsApp settings."); }
    finally { setBusy(false); }
  }

  return <div className="customer-app">
    <CustomerHeader />
    <main className="cm-page cm-settings-page">
      <CustomerPageBack />
      <div className="cm-page-heading"><p className="cm-eyebrow">STAY IN THE LOOP</p><h1>Notifications and location</h1></div>
      <LocationPermissionSettings app="customer" />
      <PushSubscribe app="customer" />
      <section className="cm-settings-card cm-settings-section">
        <h2>WhatsApp order updates</h2>
        <p>{preferences?.whatsappLinked ? "Your verified number can receive order updates." : "Link your WhatsApp from an order tracking page before managing updates."}</p>
        <button className="cm-button cm-button--secondary w-full" aria-busy={busy} disabled={!preferences?.whatsappLinked || busy} onClick={() => void toggleWhatsapp()}>{busy ? "Updating…" : preferences?.whatsappUpdates ? "Turn off WhatsApp updates" : "Turn on WhatsApp updates"}</button>
      </section>
      {error && <p className="cm-form-error mt-4" role="alert">{error}</p>}
    </main>
  </div>;
}
