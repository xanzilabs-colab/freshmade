"use client";

import appConfig from "../../../config/fetcha-apps.json";

export type AuthCallbackApp = "customer" | "vendor" | "driver";

export function appAuthCallbackUrl(app: AuthCallbackApp, intent?: "link") {
  const appConfigEntry = appConfig.androidApps.find((entry) => entry.role === app);
  if (!appConfigEntry) throw new Error("This Fetcha app is not configured for sign-in.");
  const hostname = window.location.hostname.toLowerCase();
  const isLocalHost = hostname === "localhost" || hostname === "127.0.0.1";
  const isVercelPreview = hostname.endsWith(".vercel.app");
  const origin = isLocalHost || isVercelPreview
    ? window.location.origin
    : `https://${appConfigEntry.host}`;
  const callbackPath = isLocalHost || isVercelPreview ? `/auth/callback/${app}` : "/auth/callback";
  const callbackUrl = new URL(callbackPath, origin);
  if (intent) callbackUrl.searchParams.set("intent", intent);
  return callbackUrl;
}
