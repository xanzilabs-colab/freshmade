"use client";

import { useState } from "react";
import { useEffect } from "react";
import { ensureCustomerSession } from "@/lib/customer-session";

type AppRole = "customer" | "vendor" | "driver";

function applicationKey(value: string) {
  const padding = "=".repeat((4 - value.length % 4) % 4);
  const base64 = `${value}${padding}`.replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  return Uint8Array.from(raw, (character) => character.charCodeAt(0));
}

export function PushSubscribe({ embedded = false, onEnabled, app = "customer" }: { embedded?: boolean; onEnabled?: () => void; app?: AppRole }) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    if (!("serviceWorker" in navigator) || !("Notification" in window)) return;
    void navigator.serviceWorker.getRegistration().then((registration) => registration?.pushManager.getSubscription())
      .then((subscription) => setEnabled(Boolean(subscription) && Notification.permission === "granted"))
      .catch(() => setEnabled(false));
  }, []);

  async function enable() {
    setBusy(true);
    setMessage("");
    try {
      if (app === "customer") await ensureCustomerSession();
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        throw new Error("This browser does not support push notifications.");
      }
      const response = await fetch("/api/push/subscribe", { cache: "no-store" });
      if (!response.ok) throw new Error("Could not load notification settings.");
      const { publicKey } = await response.json() as { publicKey: string | null };
      if (!publicKey) throw new Error("Push notifications are not configured yet.");
      const permission = await Notification.requestPermission();
      if (permission !== "granted") throw new Error("Allow notifications in your browser settings to continue.");
      await navigator.serviceWorker.register("/sw.js");
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription() ?? await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: applicationKey(publicKey),
      });
      const saved = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(subscription.toJSON()),
      });
      if (!saved.ok) {
        const body = await saved.json() as { error?: string };
        throw new Error(body.error ?? "Could not save notification settings.");
      }
      setEnabled(true);
      setMessage("Notifications are on for this device.");
      onEnabled?.();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not enable notifications.");
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    setMessage("");
    try {
      if (app === "customer") await ensureCustomerSession();
      const registration = await navigator.serviceWorker.getRegistration();
      const subscription = await registration?.pushManager.getSubscription();
      if (!subscription) {
        setEnabled(false);
        setMessage("Notifications are already off for this device.");
        return;
      }
      const response = await fetch("/api/push/subscribe", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint: subscription.endpoint }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not turn off notifications.");
      await subscription.unsubscribe();
      setEnabled(false);
      setMessage("Notifications are off for this device.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not turn off notifications.");
    } finally { setBusy(false); }
  }

  return <section className={embedded ? "cm-push-settings" : "cm-settings-card cm-settings-section"}>
    <h2 className="font-bold">Get order updates</h2>
    <p className="mt-1 text-sm text-[var(--text-2)]">Allow notifications so you know when your food is ready.</p>
    <button className="cm-button cm-button--secondary w-full" type="button" aria-busy={busy} disabled={busy} onClick={() => void (enabled ? disable() : enable())}>
      {busy ? "Please wait…" : enabled ? "Turn off notifications" : "Turn on notifications"}
    </button>
    {message && <p className="mt-2 text-sm" role="status">{message}</p>}
  </section>;
}
