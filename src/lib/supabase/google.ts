"use client";

import { Browser } from "@capacitor/browser";
import { Capacitor } from "@capacitor/core";
import { supabaseBrowser } from "@/lib/supabase/browser";
import appConfig from "../../../config/fetcha-apps.json";

export type GoogleApp = "customer" | "vendor" | "driver";

export async function startGoogleAuth(app: GoogleApp, linkCurrentIdentity = false) {
  const native = Capacitor.isNativePlatform();
  const appConfigEntry = appConfig.androidApps.find((entry) => entry.role === app);
  const nativeApp = native
    ? appConfig.androidApps.find((entry) => entry.role === app && navigator.userAgent.includes(entry.userAgent))
    : undefined;
  if (!appConfigEntry) throw new Error("This Fetcha app is not configured for Google sign-in.");
  if (native && !nativeApp) throw new Error("This Fetcha app could not be identified for Google sign-in.");
  const hostname = window.location.hostname.toLowerCase();
  const isFetchaHost = hostname === appConfig.apexHost
    || hostname === appConfig.wwwHost
    || hostname === appConfigEntry.host
    || hostname.endsWith(`.${appConfig.apexHost}`);
  const callbackOrigin = `https://${(nativeApp ?? (isFetchaHost ? appConfigEntry : undefined))?.host ?? hostname}`;
  const resolvedCallbackOrigin = native || isFetchaHost ? callbackOrigin : window.location.origin;
  const callbackUrl = new URL("/auth/callback", resolvedCallbackOrigin);
  callbackUrl.searchParams.set("app", app);
  if (native) callbackUrl.searchParams.set("native", "1");
  if (app === "customer" && linkCurrentIdentity) callbackUrl.searchParams.set("intent", "link");
  const supabase = supabaseBrowser();
  const options = { redirectTo: callbackUrl.toString(), ...(native ? { skipBrowserRedirect: true } : {}) };
  const result = linkCurrentIdentity
    ? await supabase.auth.linkIdentity({ provider: "google", options })
    : await supabase.auth.signInWithOAuth({ provider: "google", options });
  if (result.error) throw result.error;
  if (native) {
    if (!result.data.url) throw new Error("Google sign-in did not return a browser URL.");
    await Browser.open({ url: result.data.url });
  }
}
