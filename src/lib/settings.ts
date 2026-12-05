import "server-only";
import { supabaseAdmin } from "./supabase/admin";

export async function getSettings() {
  const { data, error } = await supabaseAdmin().from("platform_settings").select("key,value");
  if (error) throw error;
  return Object.fromEntries((data ?? []).map(({ key, value }) => [key, value])) as Record<string, unknown>;
}
