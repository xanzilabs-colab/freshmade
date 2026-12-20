import "server-only";
import { createClient } from "@supabase/supabase-js";
import { fetchWithTimeout } from "./fetch-with-timeout";

export function supabaseAdmin(options: { signal?: AbortSignal } = {}) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase server credentials are not configured.");
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (input, init) => fetchWithTimeout(input, init, options.signal) },
  });
}
