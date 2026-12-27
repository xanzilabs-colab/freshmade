"use client";

import { useEffect, useRef, useState } from "react";
import type { Messaging } from "firebase/messaging";
import { ensureCustomerSession } from "@/lib/customer-session";
import { getFirebaseWebConfig } from "@/lib/firebase-web-config";
import {
  firebaseWebMessagingSupported,
  getFirebaseWebMessaging,
  getFirebaseWebPushToken,
  removeLegacyWebPushSubscription,
  revokeFirebaseWebPushToken,
  saveFirebaseWebPushToken,
} from "@/lib/firebase-web-push-client";
import { useToast } from "@/components/customer/account-ui";

type AppRole = "customer" | "vendor" | "driver" | "admin";
type Appearance = "default" | "order-switch" | "account-switch";
type Props = { embedded?: boolean; onEnabled?: () => void; app?: AppRole; appearance?: Appearance };
type Status = "checking" | "off" | "enabled" | "blocked" | "unsupported";

function isInstalledIOSApp() {
  const ios = /iPhone|iPad|iPod/i.test(navigator.userAgent)
    || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  return !ios || Boolean(
    (navigator as Navigator & { standalone?: boolean }).standalone
    || window.matchMedia("(display-mode: standalone)").matches,
  );
}

function statusLabel(status: Status) {
  if (status === "checking") return "Checking this device…";
  if (status === "enabled") return "Enabled · This device";
  if (status === "blocked") return "Blocked · Change browser settings";
  if (status === "unsupported") return "Unsupported on this device";
  return "Off · This device";
}

export function FirebaseWebPushSubscribe({
  embedded = false,
  onEnabled,
  app = "customer",
  appearance = "default",
}: Props) {
  const [status, setStatus] = useState<Status>("checking");
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [message, setMessage] = useState("");
  const [messageKind, setMessageKind] = useState<"error" | "info" | "success">("info");
  const [token, setToken] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const messagingRef = useRef<Messaging | null>(null);
  const { show, toast } = useToast();

  useEffect(() => {
    let active = true;
    let unsubscribe = () => {};
    void (async () => {
      if (!getFirebaseWebConfig() || !process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY) {
        setStatus("unsupported");
        setMessage("Firebase web notifications are not configured for this deployment.");
        return;
      }
      if (!("serviceWorker" in navigator) || !("Notification" in window)) {
        setStatus("unsupported");
        setMessage("This browser does not support push notifications.");
        return;
      }
      if (!isInstalledIOSApp()) {
        setStatus("unsupported");
        setMessage("On iPhone or iPad, add Fetcha to your Home Screen and open the installed app before enabling notifications.");
        return;
      }
      if (Notification.permission === "denied") {
        setStatus("blocked");
        setMessage("Notifications are blocked. Allow them in your browser or device settings, then try again.");
        return;
      }
      if (!await firebaseWebMessagingSupported()) {
        setStatus("unsupported");
        setMessage("This browser does not support Firebase web push notifications.");
        return;
      }
      const messaging = await getFirebaseWebMessaging();
      if (!active) return;
      messagingRef.current = messaging;
      const { onMessage } = await import("firebase/messaging");
      unsubscribe = onMessage(messaging, (payload) => {
        const title = payload.notification?.title ?? "Fetcha update";
        const body = payload.notification?.body;
        show(body ? `${title}: ${body}` : title);
      });
      if (Notification.permission === "granted") {
        if (app === "customer") await ensureCustomerSession();
        const existingToken = await getFirebaseWebPushToken(messaging);
        await saveFirebaseWebPushToken(existingToken);
        await removeLegacyWebPushSubscription();
        if (!active) return;
        setToken(existingToken);
        setStatus("enabled");
      } else {
        setStatus("off");
      }
    })().catch((error: unknown) => {
      if (!active) return;
      setStatus("off");
      setMessageKind("error");
      setMessage(error instanceof Error ? error.message : "Could not check Firebase notification settings.");
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [app, retry, show]);

  async function enable() {
    if (!("Notification" in window)) return;
    if (!isInstalledIOSApp()) {
      setStatus("unsupported");
      setMessage("On iPhone or iPad, add Fetcha to your Home Screen and open the installed app before enabling notifications.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const permissionRequest = Notification.requestPermission();
      const permission = await permissionRequest;
      if (permission !== "granted") {
        setStatus(permission === "denied" ? "blocked" : "off");
        setMessageKind("info");
        setMessage(permission === "denied"
          ? "Notifications are blocked. Allow them in your browser or device settings."
          : "Allow notifications to enable updates.");
        return;
      }
      if (app === "customer") await ensureCustomerSession();
      const messaging = messagingRef.current ?? await getFirebaseWebMessaging();
      messagingRef.current = messaging;
      const newToken = await getFirebaseWebPushToken(messaging);
      await saveFirebaseWebPushToken(newToken);
      await removeLegacyWebPushSubscription();
      setToken(newToken);
      setStatus("enabled");
      setMessageKind("success");
      setMessage("Notifications are enabled on this device.");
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
      const messaging = messagingRef.current ?? await getFirebaseWebMessaging();
      const currentToken = token ?? await getFirebaseWebPushToken(messaging);
      await revokeFirebaseWebPushToken(messaging, currentToken);
      setToken(null);
      setStatus("off");
      setMessageKind("success");
      setMessage("Notifications are off for this device.");
    } catch (error) {
      setMessageKind("error");
      setMessage(error instanceof Error ? error.message : "Could not turn off notifications.");
    } finally {
      setBusy(false);
    }
  }

  async function sendTest() {
    if (!token) return;
    setTesting(true);
    setMessage("");
    try {
      const response = await fetch("/api/push/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "firebase-web", endpoint: token }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not send a test notification.");
      setMessageKind("success");
      setMessage("Test sent. Check this device's notifications.");
    } catch (error) {
      setMessageKind("error");
      setMessage(error instanceof Error ? error.message : "Could not send a test notification.");
    } finally {
      setTesting(false);
    }
  }

  const disabled = busy || status === "checking" || status === "blocked" || status === "unsupported";
  const action = status === "enabled" ? disable : enable;
  const renderedMessage = message && <p className={`fm-snackbar fm-snackbar--${messageKind}`} role={messageKind === "error" ? "alert" : "status"}>{message}</p>;

  if (appearance === "order-switch") {
    return <section className="cm-push-order">
      <div className="cm-push-order-row">
        <span className="cm-push-order-icon" aria-hidden="true"><BellIcon /></span>
        <span className="cm-push-order-copy"><b>Order updates</b><small>{statusLabel(status)}</small></span>
        <button className="cm-push-order-switch" type="button" role="switch" aria-checked={status === "enabled"} aria-label="Order notifications" aria-busy={busy} disabled={disabled && status !== "enabled"} onClick={() => void action()} />
      </div>
      {status === "enabled" && <button className="cm-push-order-test" type="button" aria-busy={testing} disabled={testing} onClick={() => void sendTest()}>{testing ? "Sending test…" : "Send a test notification"}</button>}
      {status === "blocked" && <button className="cm-push-order-test" type="button" onClick={() => setRetry((value) => value + 1)}>Check again</button>}
      {renderedMessage}{toast}
    </section>;
  }

  if (appearance === "account-switch") {
    return <section className="cm-account-notification-control">
      <span className="cm-account-notification-icon"><BellIcon /></span>
      <span className="cm-account-notification-copy"><strong>Push notifications</strong><small>{statusLabel(status)}</small></span>
      <button className="cm-account-switch" type="button" role="switch" aria-checked={status === "enabled"} aria-label="Push notifications" aria-busy={busy} disabled={disabled && status !== "enabled"} onClick={() => void action()} />
      {status === "enabled" && <button className="cm-account-notification-test" type="button" aria-busy={testing} disabled={testing} onClick={() => void sendTest()}>{testing ? "Sending test…" : "Send a test notification"}</button>}
      {status === "blocked" && <button className="cm-account-notification-test" type="button" onClick={() => setRetry((value) => value + 1)}>Check again</button>}
      {renderedMessage}{toast}
    </section>;
  }

  return <section className={embedded ? "cm-push-settings" : "cm-settings-card cm-settings-section"}>
    <h2>{app === "admin" ? "Browser notifications" : "Get order updates"}</h2>
    <p className="mt-1 text-sm text-[var(--text-2)]">{statusLabel(status)}. Allow notifications so Fetcha can send updates when this app is closed.</p>
    <button className="cm-button cm-button--secondary w-full" type="button" aria-busy={busy} disabled={disabled && status !== "enabled"} onClick={() => void action()}>
      {busy ? "Please wait…" : status === "enabled" ? "Turn off notifications" : status === "blocked" ? "Notifications blocked" : status === "unsupported" ? "Notifications unsupported" : status === "checking" ? "Checking notifications…" : "Enable notifications"}
    </button>
    {status === "enabled" && <button className="cm-button cm-button--secondary mt-3 w-full" type="button" aria-busy={testing} disabled={testing} onClick={() => void sendTest()}>{testing ? "Sending test…" : "Send a test notification"}</button>}
    {(status === "blocked" || status === "unsupported") && <button className="cm-button cm-button--secondary mt-3 w-full" type="button" onClick={() => setRetry((value) => value + 1)}>Check again</button>}
    {renderedMessage}{toast}
  </section>;
}

function BellIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 17v-6a6 6 0 0 1 12 0v6l2 2H4zM10 21h4" /></svg>;
}
