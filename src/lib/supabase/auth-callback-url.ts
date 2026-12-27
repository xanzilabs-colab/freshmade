"use client";

import { Capacitor } from "@capacitor/core";
import appConfig from "../../../config/fetcha-apps.json";

export type AuthCallbackApp = "customer" | "vendor" | "driver";

export function appAuthCallbackUrl(app: AuthCallbackApp, intent?: "link") {
  const appConfigEntry = appConfig.androidApps.find((entry) => entry.role === app);
  if (!appConfigEntry) throw new Error("This Fetcha app is not configured for sign-in.");
  const native = Capacitor.isNativePlatform();
  const nativeApp = native
    ? appConfig.androidApps.find((entry) => entry.role === app && navigator.userAgent.includes(entry.userAgent))
    : undefined;
  if (native && !nativeApp) throw new Error("This Fetcha app could not be identified for sign-in.");

  const hostname = window.location.hostname.toLowerCase();
  const isFetchaHost = hostname === appConfig.apexHost
    || hostname === appConfig.wwwHost
    || hostname === appConfigEntry.host
    || hostname.endsWith(`.${appConfig.apexHost}`);
  const callbackHost = nativeApp ?? (isFetchaHost ? appConfigEntry : undefined);
  const origin = native || isFetchaHost ? `https://${callbackHost?.host ?? hostname}` : window.location.origin;
  const callbackUrl = new URL("/auth/callback", origin);
  callbackUrl.searchParams.set("app", app);
  if (native) callbackUrl.searchParams.set("native", "1");
  if (intent) callbackUrl.searchParams.set("intent", intent);
  return callbackUrl;
}
