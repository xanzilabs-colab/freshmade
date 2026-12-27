"use client";

import { App } from "@capacitor/app";
import { Browser } from "@capacitor/browser";
import { Capacitor } from "@capacitor/core";
import { PushNotifications } from "@capacitor/push-notifications";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import appConfig from "../../../config/fetcha-apps.json";

export function AppLinkHandler() {
  const router = useRouter();

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const app = appConfig.androidApps.find((entry) => navigator.userAgent.includes(entry.userAgent));
    if (!app) return;

    let active = true;
    let lastHandledUrl = "";
    let lastHandledAt = 0;
    const navigateToAppUrl = (url: string) => {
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
      const isNativeOAuthCallback = incoming.protocol === `${app.oauthScheme}:`
        && incoming.hostname === "auth"
        && incoming.pathname === "/callback";
      const isHttpsOAuthCallback = incoming.protocol === "https:"
        && incoming.hostname === app.host
        && incoming.pathname === "/auth/callback"
        && incoming.searchParams.get("native") === "1";
      if (!isNativeOAuthCallback && (incoming.protocol !== "https:" || incoming.hostname !== app.host)) return;
      let target = `${incoming.pathname}${incoming.search}${incoming.hash}`;
      if (isNativeOAuthCallback || isHttpsOAuthCallback) {
        void Browser.close().catch((error: unknown) => {
          console.error("Could not close the OAuth browser after receiving an app link.", error);
        });
        const callbackParams = new URLSearchParams();
        callbackParams.set("app", app.role);
        if (incoming.searchParams.get("app") !== app.role) {
          callbackParams.set("error", "invalid_app");
        } else {
          const code = incoming.searchParams.get("code");
          if (code) callbackParams.set("code", code);
          else callbackParams.set("error", incoming.searchParams.get("error") ?? "missing_code");
          if (app.role === "customer" && incoming.searchParams.get("intent") === "link") {
            callbackParams.set("intent", "link");
          }
        }
        target = `/auth/native-oauth-callback?${callbackParams.toString()}`;
      }
      const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      if (target === current) return;
      if (isNativeOAuthCallback || isHttpsOAuthCallback) {
        window.location.replace(target);
      } else {
        router.replace(target);
      }
    };
    let listenersHandles: { remove: () => Promise<void> }[] = [];
    const listeners = Promise.all([
      App.addListener("appUrlOpen", ({ url }) => navigateToAppUrl(url)),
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
      void Promise.all(listenersHandles.map((handle) => handle.remove()));
    };
  }, [router]);

  return null;
}
