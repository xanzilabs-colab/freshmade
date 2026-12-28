"use client";

import { Capacitor } from "@capacitor/core";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { appAuthCallbackUrl } from "@/lib/supabase/auth-callback-url";
import { getGoogleOAuthDestination } from "@/lib/supabase/google-oauth-destination";
import { getNativeAppForRequest } from "@/lib/native-app-routing";

export type GoogleApp = "customer" | "vendor" | "driver";

type SocialLoginModule = typeof import("@capgo/capacitor-social-login");
let nativeGoogleSignIn: Promise<SocialLoginModule> | null = null;

async function getNativeGoogleSignIn(clientId: string) {
  if (!nativeGoogleSignIn) {
    nativeGoogleSignIn = import("@capgo/capacitor-social-login")
      .then(async (module) => {
        await module.SocialLogin.initialize({
          google: { webClientId: clientId, mode: "online" },
        });
        return module;
      })
      .catch((error: unknown) => {
        nativeGoogleSignIn = null;
        throw error;
      });
  }
  return nativeGoogleSignIn;
}

function hex(bytes: Uint8Array) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function createGoogleNonce() {
  const randomBytes = crypto.getRandomValues(new Uint8Array(32));
  const rawNonce = hex(randomBytes);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(rawNonce));
  return { rawNonce, hashedNonce: hex(new Uint8Array(digest)) };
}

async function signInNatively(app: GoogleApp, supabase: ReturnType<typeof supabaseBrowser>) {
  const nativeApp = getNativeAppForRequest(window.location.hostname, navigator.userAgent);
  if (!nativeApp || nativeApp.role !== app) {
    throw new Error("This Fetcha app could not be identified for sign-in.");
  }

  const clientId = process.env.NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim();
  if (!clientId) throw new Error("Native Google sign-in is not configured. Set NEXT_PUBLIC_GOOGLE_WEB_CLIENT_ID.");

  const { SocialLogin } = await getNativeGoogleSignIn(clientId);
  const { rawNonce, hashedNonce } = await createGoogleNonce();
  const { result } = await SocialLogin.login({
    provider: "google",
    options: { scopes: ["email", "profile"], nonce: hashedNonce },
  });
  if (result.responseType !== "online" || !result.idToken) {
    throw new Error("Google did not return an ID token.");
  }

  const { data, error } = await supabase.auth.signInWithIdToken({
    provider: "google",
    token: result.idToken,
    nonce: rawNonce,
  });
  if (error) throw error;
  if (!data.user) throw new Error("Google sign-in did not return a user.");

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", data.user.id)
    .maybeSingle();
  if (profileError) throw new Error("Could not verify your account role. Try again.");
  if (!profile) throw new Error("Could not find a role for this account.");

  const destination = getGoogleOAuthDestination(app, profile.role);
  if (destination.kind !== "success") {
    const { error: signOutError } = await supabase.auth.signOut();
    if (signOutError) throw signOutError;
    throw new Error(destination.kind === "disabled"
      ? "Admin accounts cannot sign in here."
      : "This account cannot sign in to this Fetcha app.");
  }

  window.location.assign(destination.destination);
}

export async function startGoogleAuth(
  app: GoogleApp,
  linkCurrentIdentity = false,
  prompt?: "select_account",
) {
  const supabase = supabaseBrowser();
  if (Capacitor.isNativePlatform()) {
    if (linkCurrentIdentity) {
      throw new Error("Connect Google from the web app. Native Google sign-in does not use a browser callback.");
    }
    return signInNatively(app, supabase);
  }

  const callbackUrl = appAuthCallbackUrl(app, app === "customer" && linkCurrentIdentity ? "link" : undefined);
  const options = {
    redirectTo: callbackUrl.toString(),
    skipBrowserRedirect: true,
    ...(prompt ? { queryParams: { prompt } } : {}),
  };
  const result = linkCurrentIdentity
    ? await supabase.auth.linkIdentity({ provider: "google", options })
    : await supabase.auth.signInWithOAuth({ provider: "google", options });
  if (result.error) throw result.error;
  if (!result.data.url) throw new Error("Google sign-in did not return a browser URL.");
  window.location.assign(result.data.url);
}
