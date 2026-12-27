"use client";

import { Browser } from "@capacitor/browser";
import { Capacitor } from "@capacitor/core";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { appAuthCallbackUrl } from "@/lib/supabase/auth-callback-url";
import appConfig from "../../../config/fetcha-apps.json";

export type GoogleApp = "customer" | "vendor" | "driver";

export async function startGoogleAuth(
  app: GoogleApp,
  linkCurrentIdentity = false,
  prompt?: "select_account",
) {
  const native = Capacitor.isNativePlatform();
  const supabase = supabaseBrowser();
  const options = {
    redirectTo: appAuthCallbackUrl(app, app === "customer" && linkCurrentIdentity ? "link" : undefined).toString(),
    ...(prompt ? { queryParams: { prompt } } : {}),
    ...(native ? { skipBrowserRedirect: true } : {}),
  };
  const result = linkCurrentIdentity
    ? await supabase.auth.linkIdentity({ provider: "google", options })
    : await supabase.auth.signInWithOAuth({ provider: "google", options });
  if (result.error) throw result.error;
  if (native) {
    if (!result.data.url) throw new Error("Google sign-in did not return a browser URL.");
    const bootstrapUrl = new URL("/auth/native-oauth/start", `https://${appConfig.nativeAuthBootstrapHost}`);
    bootstrapUrl.searchParams.set("app", app);
    bootstrapUrl.searchParams.set("authorize_url", result.data.url);
    await Browser.open({ url: bootstrapUrl.toString() });
  }
}
