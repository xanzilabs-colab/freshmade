import type { CookieOptions, CookieOptionsWithName } from "@supabase/ssr";
import appConfig from "../../../config/fetcha-apps.json";

export const supabaseCookieOptions: CookieOptions = {
  path: "/",
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
};

const vendorHosts = new Set([
  ...appConfig.portalHosts.filter(({ role }) => role === "vendor").map(({ host }) => host),
  ...appConfig.androidApps.filter(({ role }) => role === "vendor").map(({ host }) => host),
]);

export function supabaseCookieOptionsForHost(host: string | null): CookieOptionsWithName {
  const hostname = host?.split(",")[0].trim().replace(/:\d+$/, "").toLowerCase();
  return hostname && vendorHosts.has(hostname)
    ? { ...supabaseCookieOptions, name: "sb-vendor-auth-token" }
    : supabaseCookieOptions;
}

export function isSupabaseSessionCookie(name: string) {
  return name.startsWith("sb-")
    && (name.endsWith("-auth-token") || /-auth-token\.\d+$/.test(name));
}
