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
  const [messageKind, setMessageKind] = useState<"error" | "info" | "success">("info");
  const [busy, setBusy] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [configurationRetry, setConfigurationRetry] = useState(0);
  const [configurationCheckFailed, setConfigurationCheckFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setConfigured(null);
    setConfigurationCheckFailed(false);
    setMessage("");
    setMessageKind("info");
    void Promise.all([
      fetch("/api/push/subscribe", { cache: "no-store" }).then(async (response) => {
        if (!response.ok) throw new Error("Could not check notification settings.");
        const result = await response.json() as { publicKey: string | null };
        return Boolean(result.publicKey);
      }),
      "serviceWorker" in navigator && "Notification" in window
        ? navigator.serviceWorker.getRegistration().then((registration) => registration?.pushManager.getSubscription())
        : Promise.resolve(null),
    ]).then(([hasPublicKey, subscription]) => {
      if (!active) return;
      setConfigured(hasPublicKey);
      setConfigurationCheckFailed(false);
      setEnabled(Boolean(subscription) && "Notification" in window && Notification.permission === "granted");
      if (!hasPublicKey) setMessage("Push notifications aren't configured for this app yet.");
    }).catch(() => {
      if (!active) return;
      setConfigured(false);
      setConfigurationCheckFailed(true);
      setEnabled(false);
      setMessageKind("error");
      setMessage("Could not check notification settings. Try again later.");
    });
    return () => { active = false; };
  }, [configurationRetry]);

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
      if (!publicKey) {
        setConfigured(false);
        throw new Error("Push notifications aren't configured for this app yet.");
      }
      setConfigured(true);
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
      setMessageKind("success");
      setMessage("Notifications are on for this device.");
      onEnabled?.();
    } catch (error) {
      setMessageKind("error");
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
        setMessageKind("info");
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
      setMessageKind("success");
      setMessage("Notifications are off for this device.");
    } catch (error) {
      setMessageKind("error");
      setMessage(error instanceof Error ? error.message : "Could not turn off notifications.");
    } finally { setBusy(false); }
  }

  return <section className={embedded ? "cm-push-settings" : "cm-settings-card cm-settings-section"}>
    <h2 className="font-bold">Get order updates</h2>
    <p className="mt-1 text-sm text-[var(--text-2)]">Allow notifications so you know when your food is ready.</p>
    <button className="cm-button cm-button--secondary w-full" type="button" aria-busy={busy} disabled={busy || (!enabled && configured !== true && !configurationCheckFailed)} onClick={() => {
      if (configurationCheckFailed) {
        setConfigurationRetry((retry) => retry + 1);
        return;
      }
      void (enabled ? disable() : enable());
    }}>
      {busy ? "Please wait…" : enabled ? "Turn off notifications" : configurationCheckFailed ? "Try again" : configured === null ? "Checking notifications…" : configured ? "Turn on notifications" : "Notifications unavailable"}
    </button>
    {message && <p className={`fm-snackbar fm-snackbar--${messageKind}`} role={messageKind === "error" ? "alert" : "status"}>{message}</p>}
  </section>;
}
