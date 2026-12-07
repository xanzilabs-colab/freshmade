"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PushSubscribe } from "./push-subscribe";
import { ensureCustomerSession } from "@/lib/customer-session";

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

  return <main className="mx-auto max-w-xl px-4 py-8 pb-40">
    <Link href="/account" className="font-bold text-[var(--primary-700)]">← Account</Link>
    <h1 className="my-7 text-3xl font-black">Notifications</h1>
    <PushSubscribe />
    <section className="card mt-4 p-5">
      <h2 className="font-bold">WhatsApp order updates</h2>
      <p className="mt-2 text-sm text-[var(--text-2)]">{preferences?.whatsappLinked ? "Your verified number can receive order updates." : "Link your WhatsApp from an order tracking page before managing updates."}</p>
      <button className="btn btn-secondary mt-4 w-full" disabled={!preferences?.whatsappLinked || busy} onClick={() => void toggleWhatsapp()}>{preferences?.whatsappUpdates ? "Turn off WhatsApp updates" : "Turn on WhatsApp updates"}</button>
    </section>
    {error && <p className="mt-4 text-sm text-[var(--danger)]" role="alert">{error}</p>}
  </main>;
}
