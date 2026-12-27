"use client";

import { Browser } from "@capacitor/browser";
import { Capacitor } from "@capacitor/core";
import { supabaseBrowser } from "@/lib/supabase/browser";
import appConfig from "../../../config/fetcha-apps.json";

export type GoogleApp = "customer" | "vendor" | "driver";

export async function startGoogleAuth(app: GoogleApp, linkCurrentIdentity = false) {
  const native = Capacitor.isNativePlatform();
  const nativeApp = native
    ? appConfig.androidApps.find((entry) => entry.role === app && navigator.userAgent.includes(entry.userAgent))
    : undefined;
  if (native && !nativeApp) throw new Error("This Fetcha app could not be identified for Google sign-in.");
  const callbackOrigin = nativeApp ? `https://${nativeApp.host}` : window.location.origin;
  const callbackUrl = new URL("/auth/callback", callbackOrigin);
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
