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
  const cookieDomain = isFetchaHost ? `; Domain=.${appConfig.apexHost}` : "";
  const secureCookie = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `fetcha-auth-app=${app}; Path=/; Max-Age=600; SameSite=Lax${secureCookie}${cookieDomain}`;
  document.cookie = intent
    ? `fetcha-auth-intent=${intent}; Path=/; Max-Age=600; SameSite=Lax${secureCookie}${cookieDomain}`
    : `fetcha-auth-intent=; Path=/; Max-Age=0; SameSite=Lax${secureCookie}${cookieDomain}`;
  const callbackHost = nativeApp ?? (isFetchaHost ? appConfigEntry : undefined);
  const origin = native || isFetchaHost ? `https://${callbackHost?.host ?? hostname}` : window.location.origin;
  const callbackUrl = new URL(`/auth/callback/${app}`, origin);
  callbackUrl.searchParams.set("app", app);
  if (native) callbackUrl.searchParams.set("native", "1");
  if (intent) callbackUrl.searchParams.set("intent", intent);
  return callbackUrl;
}
