import type { CookieOptions } from "@supabase/ssr";

const productionDomain = typeof window !== "undefined"
  ? window.location.hostname === "getfetcha.co.za" || window.location.hostname.endsWith(".getfetcha.co.za")
  : process.env.VERCEL_ENV === "production";

export const supabaseCookieOptions: CookieOptions = {
  path: "/",
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
  ...(productionDomain ? { domain: ".getfetcha.co.za" } : {}),
};
