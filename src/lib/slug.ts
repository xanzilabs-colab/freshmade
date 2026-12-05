import { randomBytes } from "node:crypto";
import { supabaseAdmin } from "./supabase/admin";

export function slugify(value: string) {
  return value.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "vendor";
}
export async function uniqueVendorSlug(value: string) {
  const base = slugify(value);
  for (let index = 0; index < 12; index += 1) {
    const slug = index === 0 ? base : `${base}-${randomBytes(2).toString("hex")}`;
    const { data, error } = await supabaseAdmin().from("vendors").select("id").eq("slug", slug).maybeSingle();
    if (error) throw error;
    if (!data) return slug;
  }
  throw new Error("Could not allocate a unique vendor URL.");
}
