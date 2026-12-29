import "server-only";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { cookies, headers } from "next/headers";
import { supabaseCookieOptionsForHost } from "./cookie-options";
import { fetchWithTimeout } from "./fetch-with-timeout";

export async function supabaseServer() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("Supabase browser credentials are not configured.");
  const [cookieStore, requestHeaders] = await Promise.all([cookies(), headers()]);
  return createServerClient(url, key, {
    cookieOptions: supabaseCookieOptionsForHost(
      requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host"),
      cookieStore.getAll().map(({ name }) => name),
    ),
    global: { fetch: fetchWithTimeout },
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (values: { name: string; value: string; options: CookieOptions }[]) => {
        try {
          values.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Server Components cannot mutate cookies; middleware refreshes sessions.
        }
      },
    },
  });
}
