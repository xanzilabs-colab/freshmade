"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseCookieOptionsForHost } from "./cookie-options";
import { fetchWithTimeout } from "./fetch-with-timeout";

let client: SupabaseClient | null = null;
export function supabaseBrowser() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("Supabase is not configured. Copy .env.example to .env.local and add your project keys.");
  return (client ??= createBrowserClient(url, key, {
    cookieOptions: supabaseCookieOptionsForHost(window.location.hostname),
    global: { fetch: fetchWithTimeout },
  }));
}
