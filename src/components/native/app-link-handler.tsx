"use client";

import { App } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { PushNotifications } from "@capacitor/push-notifications";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { getNativeAppForRequest, getNativeAppFromUserAgent } from "@/lib/native-app-routing";

type ForegroundPushNotice = { title: string; body: string };

export function AppLinkHandler() {
  const router = useRouter();
  const [foregroundPushNotice, setForegroundPushNotice] = useState<ForegroundPushNotice | null>(null);
  const foregroundPushTimer = useRef<number | null>(null);

  useEffect(() => {
    const userAgent = navigator.userAgent;
    const nativeAppFromUserAgent = getNativeAppFromUserAgent(userAgent);
    if (!Capacitor.isNativePlatform() && !nativeAppFromUserAgent) return;
    const app = nativeAppFromUserAgent ?? getNativeAppForRequest(window.location.hostname, userAgent);

    let active = true;
    let lastHandledUrl = "";
    let lastHandledAt = 0;
    const navigateToAppUrl = (url: string) => {
      if (!app) return;
      const now = Date.now();
      if (url === lastHandledUrl && now - lastHandledAt < 5000) return;
      lastHandledUrl = url;
      lastHandledAt = now;
      let incoming: URL;
      try {
        incoming = new URL(url, `https://${app.host}`);
      } catch {
        return;
      }
      if (incoming.protocol !== "https:" || incoming.hostname !== app.host) return;
      const target = `${incoming.pathname}${incoming.search}${incoming.hash}`;
      const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      if (target === current) return;
      router.replace(target);
    };
    let listenersHandles: { remove: () => Promise<void> }[] = [];
    const listeners = Promise.all([
      App.addListener("appUrlOpen", ({ url }) => navigateToAppUrl(url)),
      PushNotifications.addListener("pushNotificationReceived", (notification) => {
        setForegroundPushNotice({
          title: notification.title || "Fetcha update",
          body: notification.body || "",
        });
        if (foregroundPushTimer.current !== null) window.clearTimeout(foregroundPushTimer.current);
        foregroundPushTimer.current = window.setTimeout(() => {
          setForegroundPushNotice(null);
          foregroundPushTimer.current = null;
        }, 6000);
      }),
      PushNotifications.addListener("pushNotificationActionPerformed", ({ notification }) => {
        const url = notification.data?.url;
        if (typeof url === "string") navigateToAppUrl(url);
      }),
    ]);
    void listeners.then((handles) => {
      if (active) listenersHandles = handles;
      else void Promise.all(handles.map((handle) => handle.remove()));
    }).catch((error: unknown) => {
      console.error("Could not register the native app-link listener.", error);
    });
    void App.getLaunchUrl().then((launch) => {
      if (active && launch?.url) navigateToAppUrl(launch.url);
    }).catch((error: unknown) => {
      console.error("Could not read the native app launch URL.", error);
    });

    return () => {
      active = false;
      if (foregroundPushTimer.current !== null) {
        window.clearTimeout(foregroundPushTimer.current);
        foregroundPushTimer.current = null;
      }
      void Promise.all(listenersHandles.map((handle) => handle.remove()));
    };
  }, [router]);

  return foregroundPushNotice ? (
    <aside
      role="status"
      aria-live="polite"
      style={{
        position: "fixed",
        top: "calc(env(safe-area-inset-top, 0px) + 12px)",
        left: 12,
        right: 12,
        zIndex: 10000,
        padding: "14px 16px",
        borderRadius: 14,
        background: "#063f3f",
        color: "#fff",
        boxShadow: "0 8px 28px rgba(0, 0, 0, 0.24)",
      }}
    >
      <strong style={{ display: "block" }}>{foregroundPushNotice.title}</strong>
      {foregroundPushNotice.body && <span>{foregroundPushNotice.body}</span>}
    </aside>
  ) : null;
}
