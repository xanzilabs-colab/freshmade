"use client";

import { useState } from "react";
import { useEffect } from "react";
import { Capacitor } from "@capacitor/core";
import { ensureCustomerSession } from "@/lib/customer-session";
import { NativePushSubscribe } from "./native-push-subscribe";
import { FirebaseWebPushSubscribe } from "./firebase-web-push-subscribe";

type AppRole = "customer" | "vendor" | "driver" | "admin";

function applicationKey(value: string) {
  const padding = "=".repeat((4 - value.length % 4) % 4);
  const base64 = `${value}${padding}`.replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  return Uint8Array.from(raw, (character) => character.charCodeAt(0));
}

type PushSubscribeProps = { embedded?: boolean; onEnabled?: () => void; app?: AppRole; appearance?: "default" | "order-switch" | "account-switch" };

export function PushSubscribe(props: PushSubscribeProps) {
  const [native, setNative] = useState<boolean | null>(null);
  useEffect(() => { setNative(Capacitor.isNativePlatform()); }, []);
  if (native === null) return <section className={props.embedded ? "cm-push-settings" : "cm-settings-card cm-settings-section"} role="status">Checking notification settings…</section>;
  if (native) return <NativePushSubscribe {...props} />;
  if (props.app === "vendor" || props.app === "driver") return <WebPushSubscribe {...props} />;
  return process.env.NEXT_PUBLIC_FIREBASE_CONFIG
    ? <FirebaseWebPushSubscribe {...props} />
    : <WebPushSubscribe {...props} />;
}

function WebPushSubscribe({ embedded = false, onEnabled, app = "customer", appearance = "default" }: PushSubscribeProps) {
  const [message, setMessage] = useState("");
  const [messageKind, setMessageKind] = useState<"error" | "info" | "success">("info");
  const [busy, setBusy] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [configurationRetry, setConfigurationRetry] = useState(0);
  const [configurationCheckFailed, setConfigurationCheckFailed] = useState(false);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    let active = true;
    setConfigured(null);
    setConfigurationCheckFailed(false);
    setMessage("");
    setMessageKind("info");
    void (async () => {
      const response = await fetch("/api/push/subscribe", { cache: "no-store" });
      if (!response.ok) throw new Error("Could not check notification settings.");
      const result = await response.json() as { publicKey: string | null; configured?: boolean };
      const hasPublicKey = Boolean(result.publicKey && result.configured !== false);
      const registration = "serviceWorker" in navigator
        ? await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" })
        : null;
      const subscription = registration && "Notification" in window
        ? await registration.pushManager.getSubscription()
        : null;
      const permitted = Boolean(subscription) && "Notification" in window && Notification.permission === "granted";
      if (hasPublicKey && permitted && subscription) {
        if (app === "customer") await ensureCustomerSession();
        const saveResponse = await fetch("/api/push/subscribe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(subscription.toJSON()),
        });
        if (!saveResponse.ok) {
          const saveBody = await saveResponse.json() as { error?: string };
          throw new Error(saveBody.error ?? "Could not sync this device's notification settings.");
        }
      }
      if (!active) return;
      setConfigured(hasPublicKey);
      setConfigurationCheckFailed(false);
      setEnabled(permitted && hasPublicKey);
      if (!hasPublicKey) setMessage("Push notifications aren't configured for this app yet.");
    })().catch((error: unknown) => {
      if (!active) return;
      setConfigured(false);
      setConfigurationCheckFailed(true);
      setEnabled(false);
      setMessageKind("error");
      setMessage(error instanceof Error ? error.message : "Could not check notification settings. Try again later.");
    });
    return () => { active = false; };
  }, [app, configurationRetry]);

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

  async function sendTest() {
    setTesting(true);
    setMessage("");
    try {
      const registration = await navigator.serviceWorker.getRegistration();
      const subscription = await registration?.pushManager.getSubscription();
      if (!subscription) throw new Error("This device has no active push subscription. Turn notifications on again.");
      const response = await fetch("/api/push/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "webpush", endpoint: subscription.endpoint }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not send a test notification.");
      setMessageKind("success");
      setMessage("Test sent. Check this device's notifications.");
    } catch (error) {
      setMessageKind("error");
      setMessage(error instanceof Error ? error.message : "Could not send a test notification.");
    } finally {
      setTesting(false);
    }
  }

  function toggleNotifications() {
    if (configurationCheckFailed) {
      setConfigurationRetry((retry) => retry + 1);
      return;
    }
    void (enabled ? disable() : enable());
  }

  if (appearance === "order-switch") {
    return <section className="cm-push-order">
      <div className="cm-push-order-row">
        <span className="cm-push-order-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24"><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></svg>
        </span>
        <span className="cm-push-order-copy"><b>Order updates</b><small>Know when your food is ready</small></span>
        <button
          className="cm-push-order-switch"
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="Order notifications"
          aria-busy={busy}
          disabled={busy || (!enabled && configured !== true && !configurationCheckFailed)}
          onClick={toggleNotifications}
        />
      </div>
      {enabled && <button className="cm-push-order-test" type="button" aria-busy={testing} disabled={testing} onClick={() => void sendTest()}>
        {testing ? "Sending test…" : "Send a test notification"}
      </button>}
      {message && <p className={`fm-snackbar fm-snackbar--${messageKind}`} role={messageKind === "error" ? "alert" : "status"}>{message}</p>}
    </section>;
  }

  if (appearance === "account-switch") {
    return <section className="cm-account-notification-control">
      <span className="cm-account-notification-icon" aria-hidden="true"><BellIcon /></span>
      <span className="cm-account-notification-copy"><strong>Push notifications</strong><small>{configured === null ? "Checking this device…" : enabled ? "On · This device" : configured ? "Off · This device" : "Unavailable on this device"}</small></span>
      <button
        className="cm-account-switch"
        type="button"
        role="switch"
        aria-checked={enabled}
        aria-label="Push notifications"
        aria-busy={busy}
        disabled={busy || (!enabled && configured !== true && !configurationCheckFailed)}
        onClick={toggleNotifications}
      />
      {enabled && <button className="cm-account-notification-test" type="button" aria-busy={testing} disabled={testing} onClick={() => void sendTest()}>
        {testing ? "Sending test…" : "Send a test notification"}
      </button>}
      {message && <p className={`fm-snackbar fm-snackbar--${messageKind}`} role={messageKind === "error" ? "alert" : "status"}>{message}</p>}
    </section>;
  }

  return <section className={embedded ? "cm-push-settings" : "cm-settings-card cm-settings-section"}>
    <h2 className="font-bold">{app === "admin" ? "Browser notifications" : "Get order updates"}</h2>
    <p className="mt-1 text-sm text-[var(--text-2)]">{app === "admin" ? "Allow alerts for new support requests, vendor replies and important operations updates." : "Allow notifications so you know when your food is ready."}</p>
    <button className="cm-button cm-button--secondary w-full" type="button" aria-busy={busy} disabled={busy || (!enabled && configured !== true && !configurationCheckFailed)} onClick={() => {
      if (configurationCheckFailed) {
        setConfigurationRetry((retry) => retry + 1);
        return;
      }
      void (enabled ? disable() : enable());
    }}>
      {busy ? "Please wait…" : enabled ? "Turn off notifications" : configurationCheckFailed ? "Try again" : configured === null ? "Checking notifications…" : configured ? "Turn on notifications" : "Notifications unavailable"}
    </button>
    {enabled && <button className="cm-button cm-button--secondary mt-3 w-full" type="button" aria-busy={testing} disabled={testing} onClick={() => void sendTest()}>
      {testing ? "Sending test…" : "Send a test notification"}
    </button>}
    {message && <p className={`fm-snackbar fm-snackbar--${messageKind}`} role={messageKind === "error" ? "alert" : "status"}>{message}</p>}
  </section>;
}

function BellIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 17v-6a6 6 0 0 1 12 0v6l2 2H4zM10 21h4" /></svg>;
}
