"use client";

import type { Messaging } from "firebase/messaging";
import { getFirebaseWebConfig } from "@/lib/firebase-web-config";

export const FIREBASE_MESSAGING_SCOPE = "/firebase-messaging/";

export async function firebaseWebMessagingSupported() {
  const { isSupported } = await import("firebase/messaging");
  return isSupported();
}

export async function getFirebaseWebMessaging(): Promise<Messaging> {
  const config = getFirebaseWebConfig();
  if (!config) throw new Error("Firebase web messaging is not configured for this app.");
  const [appSdk, messagingSdk] = await Promise.all([import("firebase/app"), import("firebase/messaging")]);
  if (!await messagingSdk.isSupported()) throw new Error("This browser does not support Firebase web push notifications.");
  const app = appSdk.getApps().find((candidate) => candidate.name === "fetcha-web-push")
    ?? appSdk.initializeApp(config, "fetcha-web-push");
  return messagingSdk.getMessaging(app);
}

export async function getFirebaseMessagingRegistration() {
  if (!("serviceWorker" in navigator)) throw new Error("This browser does not support service workers.");
  const registration = await navigator.serviceWorker.register("/firebase-messaging-sw.js", {
    scope: FIREBASE_MESSAGING_SCOPE,
    updateViaCache: "none",
  });
  const worker = registration.installing ?? registration.waiting;
  if (!registration.active && worker) {
    await new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => reject(new Error("Firebase notification worker did not activate.")), 15_000);
      const onStateChange = () => {
        if (worker.state === "activated") {
          window.clearTimeout(timeout);
          worker.removeEventListener("statechange", onStateChange);
          resolve();
        } else if (worker.state === "redundant") {
          window.clearTimeout(timeout);
          worker.removeEventListener("statechange", onStateChange);
          reject(new Error("Firebase notification worker could not activate."));
        }
      };
      worker.addEventListener("statechange", onStateChange);
      onStateChange();
    });
  }
  if (!registration.active) throw new Error("Firebase notification worker is not active.");
  return registration;
}

export async function getFirebaseWebPushToken(messaging: Messaging) {
  const vapidKey = process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY;
  if (!vapidKey) throw new Error("Firebase Web Push VAPID key is not configured.");
  const registration = await getFirebaseMessagingRegistration();
  const { getToken } = await import("firebase/messaging");
  const token = await getToken(messaging, { vapidKey, serviceWorkerRegistration: registration });
  if (!token) throw new Error("Firebase did not return a push token.");
  return token;
}

export async function saveFirebaseWebPushToken(token: string) {
  const response = await fetch("/api/push/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  });
  const body = await response.json() as { error?: string };
  if (!response.ok) throw new Error(body.error ?? "Could not save notification settings.");
}

export async function removeLegacyWebPushSubscription() {
  try {
    const registration = await navigator.serviceWorker.getRegistration(new URL("/", window.location.origin));
    const subscription = await registration?.pushManager.getSubscription();
    if (!subscription) return;
    const response = await fetch("/api/push/subscribe", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint: subscription.endpoint }),
    });
    if (!response.ok) console.error("Could not remove the retired browser push subscription.", await response.text());
    await subscription.unsubscribe();
  } catch (error) {
    console.error("Could not remove the retired browser push subscription.", error);
  }
}

export async function revokeFirebaseWebPushToken(messaging: Messaging, token: string) {
  const { deleteToken } = await import("firebase/messaging");
  let removalError: Error | null = null;
  try {
    const response = await fetch("/api/push/token", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    });
    const body = await response.json() as { error?: string };
    if (!response.ok) throw new Error(body.error ?? "Could not remove notification settings.");
  } catch (error) {
    removalError = error instanceof Error ? error : new Error("Could not remove notification settings.");
  } finally {
    try {
      await deleteToken(messaging);
    } finally {
      const registration = await navigator.serviceWorker.getRegistration(new URL(FIREBASE_MESSAGING_SCOPE, window.location.origin));
      await registration?.unregister();
    }
  }
  if (removalError) throw removalError;
}

export async function deleteFirebaseWebPushTokenOnSignOut() {
  if (typeof window === "undefined" || !("serviceWorker" in navigator) || !("Notification" in window)) return;
  if (!getFirebaseWebConfig() || !process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY) return;
  let messaging: Messaging | null = null;
  try {
    messaging = await getFirebaseWebMessaging();
    if (!messaging) return;
    const registration = await navigator.serviceWorker.getRegistration(new URL(FIREBASE_MESSAGING_SCOPE, window.location.origin));
    if (!registration || Notification.permission !== "granted") return;
    const { getToken } = await import("firebase/messaging");
    const token = await getToken(messaging, {
      vapidKey: process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY,
      serviceWorkerRegistration: registration,
    });
    if (token) await revokeFirebaseWebPushToken(messaging, token);
  } catch (error) {
    console.error("Could not remove this device's Firebase push token during sign-out.", error);
  }
}
