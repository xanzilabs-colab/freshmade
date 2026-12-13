"use client";

import { supabaseBrowser } from "@/lib/supabase/browser";

export type GoogleApp = "customer" | "vendor" | "driver";

export async function startGoogleAuth(app: GoogleApp, linkCurrentIdentity = false) {
  const callbackUrl = new URL("/auth/callback", window.location.origin);
  callbackUrl.searchParams.set("app", app);
  if (app === "customer" && linkCurrentIdentity) callbackUrl.searchParams.set("intent", "link");
  const supabase = supabaseBrowser();
  const options = { redirectTo: callbackUrl.toString() };
  const result = linkCurrentIdentity
    ? await supabase.auth.linkIdentity({ provider: "google", options })
    : await supabase.auth.signInWithOAuth({ provider: "google", options });
  if (result.error) throw result.error;
}
