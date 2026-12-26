import type { CookieOptions } from "@supabase/ssr";

export const supabaseCookieOptions: CookieOptions = {
  path: "/",
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
};

export function isSupabaseSessionCookie(name: string) {
  return name.startsWith("sb-")
    && (name.endsWith("-auth-token") || /-auth-token\.\d+$/.test(name));
}
