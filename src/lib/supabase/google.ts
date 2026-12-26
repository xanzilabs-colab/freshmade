"use client";

import { Browser } from "@capacitor/browser";
import { Capacitor } from "@capacitor/core";
import { supabaseBrowser } from "@/lib/supabase/browser";

export type GoogleApp = "customer" | "vendor" | "driver";

export async function startGoogleAuth(app: GoogleApp, linkCurrentIdentity = false) {
  const callbackUrl = new URL("/auth/callback", window.location.origin);
  callbackUrl.searchParams.set("app", app);
  if (app === "customer" && linkCurrentIdentity) callbackUrl.searchParams.set("intent", "link");
  const supabase = supabaseBrowser();
  const native = Capacitor.isNativePlatform();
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
