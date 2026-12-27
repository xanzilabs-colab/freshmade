"use client";

import { PushNotifications } from "@capacitor/push-notifications";
import { useEffect, useState } from "react";
import { ensureCustomerSession } from "@/lib/customer-session";
import { getNativeFirebaseMessagingStatus, nativeFirebaseMessagingSetupMessage } from "@/lib/native-push-capabilities";

type AppRole = "customer" | "vendor" | "driver" | "admin";
type Appearance = "default" | "order-switch" | "account-switch";
type Props = { embedded?: boolean; onEnabled?: () => void; app?: AppRole; appearance?: Appearance };

export function nativePushTokenKey() {
  return `fetcha:fcm-token:${window.location.hostname}`;
}

async function requestFcmToken() {
  const current = await PushNotifications.checkPermissions();
  const permission = current.receive === "granted" ? current : await PushNotifications.requestPermissions();
  if (permission.receive !== "granted") throw new Error("Allow notifications in your device settings to continue.");

  let registrationListener: { remove: () => Promise<void> } | undefined;
  let errorListener: { remove: () => Promise<void> } | undefined;
  let timeout: number | undefined;
  let resolveToken!: (token: string) => void;
  let rejectToken!: (error: Error) => void;
  const tokenPromise = new Promise<string>((resolve, reject) => {
    resolveToken = resolve;
    rejectToken = reject;
  });

  try {
    registrationListener = await PushNotifications.addListener("registration", ({ value }) => resolveToken(value));
    errorListener = await PushNotifications.addListener("registrationError", ({ error }) => rejectToken(new Error(error)));
    timeout = window.setTimeout(() => rejectToken(new Error("Firebase did not return a device token. Check this app's Firebase configuration.")), 20000);
    await PushNotifications.register();
    return await tokenPromise;
  } finally {
    if (timeout !== undefined) window.clearTimeout(timeout);
    await Promise.all([registrationListener?.remove(), errorListener?.remove()]);
  }
}

export function NativePushSubscribe({ embedded = false, onEnabled, app = "customer", appearance = "default" }: Props) {
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [message, setMessage] = useState("");
  const [messageKind, setMessageKind] = useState<"error" | "info" | "success">("info");
  const [retry, setRetry] = useState(0);
  const [configurationCheckFailed, setConfigurationCheckFailed] = useState(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      const firebaseStatus = await getNativeFirebaseMessagingStatus();
      const response = await fetch("/api/push/subscribe", { cache: "no-store" });
      if (!response.ok) throw new Error("Could not check native notification settings.");
      const result = await response.json() as { nativePushConfigured?: boolean };
      if (firebaseStatus !== "configured") {
        if (!active) return;
        setConfigured(false);
        setEnabled(false);
        setConfigurationCheckFailed(false);
        setMessage(nativeFirebaseMessagingSetupMessage(firebaseStatus));
        return;
      }
      if (!result.nativePushConfigured) {
        if (!active) return;
        setConfigured(false);
        setEnabled(false);
        setConfigurationCheckFailed(false);
        setMessage("Native push notifications are not configured on the server yet.");
        return;
      }
      let token = localStorage.getItem(nativePushTokenKey());
      if (result.nativePushConfigured && token) {
        if (app === "customer") await ensureCustomerSession();
        const permission = await PushNotifications.checkPermissions();
        if (permission.receive === "granted") token = await requestFcmToken();
        else {
          const removed = await fetch("/api/push/subscribe", {
            method: "DELETE",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ endpoint: token }),
          });
          if (!removed.ok) throw new Error("Could not remove native notifications after permission was revoked.");
          localStorage.removeItem(nativePushTokenKey());
          token = null;
        }
      }
      if (result.nativePushConfigured && token) {
        const saved = await fetch("/api/push/subscribe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ kind: "fcm", token }),
        });
        if (!saved.ok) {
          const body = await saved.json() as { error?: string };
          throw new Error(body.error ?? "Could not sync native notification settings.");
        }
        localStorage.setItem(nativePushTokenKey(), token);
      }
      if (!active) return;
      setConfigured(true);
      setEnabled(Boolean(token));
      setConfigurationCheckFailed(false);
    })().catch((error: unknown) => {
      if (!active) return;
      setConfigured(false);
      setEnabled(false);
      setConfigurationCheckFailed(true);
      setMessageKind("error");
      setMessage(error instanceof Error ? error.message : "Could not check native notification settings.");
    });
    return () => { active = false; };
  }, [app, retry]);

  async function enable() {
    setBusy(true);
    setMessage("");
    try {
      const firebaseStatus = await getNativeFirebaseMessagingStatus();
      if (firebaseStatus !== "configured") {
        setConfigured(false);
        setMessageKind("error");
        setMessage(nativeFirebaseMessagingSetupMessage(firebaseStatus));
        return;
      }
      if (app === "customer") await ensureCustomerSession();
      const token = await requestFcmToken();
      const response = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "fcm", token }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not save native notification settings.");
      localStorage.setItem(nativePushTokenKey(), token);
      setEnabled(true);
      setConfigured(true);
      setMessageKind("success");
      setMessage("Notifications are on for this device.");
      onEnabled?.();
    } catch (error) {
      setMessageKind("error");
      setMessage(error instanceof Error ? error.message : "Could not enable native notifications.");
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    setMessage("");
    try {
      if (app === "customer") await ensureCustomerSession();
      const token = localStorage.getItem(nativePushTokenKey());
      if (token) {
        const response = await fetch("/api/push/subscribe", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint: token }),
        });
        const body = await response.json() as { error?: string };
        if (!response.ok) throw new Error(body.error ?? "Could not turn off native notifications.");
      }
      await PushNotifications.unregister();
      localStorage.removeItem(nativePushTokenKey());
      setEnabled(false);
      setMessageKind("success");
      setMessage("Notifications are off for this device.");
    } catch (error) {
      setMessageKind("error");
      setMessage(error instanceof Error ? error.message : "Could not turn off native notifications.");
    } finally {
      setBusy(false);
    }
  }

  async function sendTest() {
    setTesting(true);
    setMessageKind("info");
    setMessage("The test arrives in about 5 seconds. Switch to your Home screen now.");
    try {
      const token = localStorage.getItem(nativePushTokenKey());
      if (!token) throw new Error("This device has no saved push token. Turn notifications on again.");
      const response = await fetch("/api/push/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "fcm", endpoint: token, backgroundTest: true }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not send a test notification.");
      setMessageKind("success");
      setMessage("Firebase accepted the test. Check the notification shade or the in-app alert.");
    } catch (error) {
      setMessageKind("error");
      setMessage(error instanceof Error ? error.message : "Could not send a native test notification.");
    } finally {
      setTesting(false);
    }
  }

  const action = enabled ? disable : enable;
  const buttonDisabled = busy || (!enabled && configured !== true);
  if (appearance === "order-switch") {
    return <section className="cm-push-order">
      <div className="cm-push-order-row">
        <span className="cm-push-order-icon" aria-hidden="true"><BellIcon /></span>
        <span className="cm-push-order-copy"><b>Order updates</b><small>Know when your food is ready</small></span>
        <button className="cm-push-order-switch" type="button" role="switch" aria-checked={enabled} aria-label="Order notifications" aria-busy={busy} disabled={buttonDisabled} onClick={() => void action()} />
      </div>
      {enabled && <button className="cm-push-order-test" type="button" aria-busy={testing} disabled={testing} onClick={() => void sendTest()}>{testing ? "Sending test…" : "Send a test notification"}</button>}
      {message && <p className={`fm-snackbar fm-snackbar--${messageKind}`} role={messageKind === "error" ? "alert" : "status"}>{message}</p>}
    </section>;
  }
  if (appearance === "account-switch") {
    return <section className="cm-account-notification-control">
      <span className="cm-account-notification-icon"><BellIcon /></span>
      <span className="cm-account-notification-copy"><strong>Push notifications</strong><small>{configured === null ? "Checking this device…" : enabled ? "On · This device" : configured ? "Off · This device" : "Unavailable on this device"}</small></span>
      <button className="cm-account-switch" type="button" role="switch" aria-checked={enabled} aria-label="Push notifications" aria-busy={busy} disabled={buttonDisabled} onClick={() => void action()} />
      {enabled && <button className="cm-account-notification-test" type="button" aria-busy={testing} disabled={testing} onClick={() => void sendTest()}>{testing ? "Sending test…" : "Send a test notification"}</button>}
      {message && <p className={`fm-snackbar fm-snackbar--${messageKind}`} role={messageKind === "error" ? "alert" : "status"}>{message}</p>}
    </section>;
  }

  return <section className={embedded ? "cm-push-settings" : "cm-settings-card cm-settings-section"}>
    <h2 className="font-bold">{app === "admin" ? "Native notifications" : "Get order updates"}</h2>
    <p className="mt-1 text-sm text-[var(--text-2)]">Allow native notifications so you know when Fetcha has an update for you.</p>
    <button className="cm-button cm-button--secondary w-full" type="button" aria-busy={busy} disabled={buttonDisabled} onClick={() => void action()}>
      {busy ? "Please wait…" : enabled ? "Turn off notifications" : configured === null ? "Checking notifications…" : configured ? "Turn on notifications" : "Notifications unavailable"}
    </button>
    {enabled && <button className="cm-button cm-button--secondary mt-3 w-full" type="button" aria-busy={testing} disabled={testing} onClick={() => void sendTest()}>{testing ? "Sending test…" : "Send a test notification"}</button>}
    {message && <p className={`fm-snackbar fm-snackbar--${messageKind}`} role={messageKind === "error" ? "alert" : "status"}>{message}</p>}
    {configurationCheckFailed && <button className="cm-button cm-button--secondary mt-3 w-full" type="button" onClick={() => setRetry((value) => value + 1)}>Try again</button>}
  </section>;
}

function BellIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 17v-6a6 6 0 0 1 12 0v6l2 2H4zM10 21h4" /></svg>;
}
