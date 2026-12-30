import type { CookieOptions, CookieOptionsWithName } from "@supabase/ssr";
import appConfig from "../../../config/fetcha-apps.json";

export const supabaseCookieOptions: CookieOptions = {
  path: "/",
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
};

export const vendorSupabaseCookieName = "fetcha-vendor-auth-token";

const vendorHosts = new Set([
  ...appConfig.portalHosts.filter(({ role }) => role === "vendor").map(({ host }) => host),
  ...appConfig.androidApps.filter(({ role }) => role === "vendor").map(({ host }) => host),
]);

export function supabaseCookieOptionsForHost(host: string | null, cookieNames: readonly string[] = []): CookieOptionsWithName {
  if (cookieNames.some((name) => name === vendorSupabaseCookieName || name.startsWith(`${vendorSupabaseCookieName}.`))) {
    return { ...supabaseCookieOptions, name: vendorSupabaseCookieName };
  }
  const hostname = host?.split(",")[0].trim().replace(/:\d+$/, "").toLowerCase();
  return hostname && vendorHosts.has(hostname)
    ? { ...supabaseCookieOptions, name: vendorSupabaseCookieName }
    : supabaseCookieOptions;
}

export function isSupabaseSessionCookie(name: string) {
  return name === vendorSupabaseCookieName
    || (name.startsWith("sb-")
      && (name.endsWith("-auth-token") || /-auth-token\.\d+$/.test(name)));
}

export function isLegacySharedDomainSessionCookie(name: string) {
  return name !== vendorSupabaseCookieName && isSupabaseSessionCookie(name);
}
