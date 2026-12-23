import type { supabaseAdmin } from "@/lib/supabase/admin";
import { LIVESTOCK_CATEGORY_SLUGS } from "@/lib/livestock-listings";

type AdminClient = ReturnType<typeof supabaseAdmin>;

export type LivestockProductCategory = {
  id: string;
  slug: typeof LIVESTOCK_CATEGORY_SLUGS[number];
  name: string;
};

export function isMissingLivestockProductColumns(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("message" in error)) return false;
  const code = "code" in error ? error.code : null;
  if (code !== "42703" && code !== "PGRST204") return false;
  return typeof error.message === "string"
    && /livestock_category_id|livestock_color/.test(error.message);
}

export async function livestockListingSchemaInstalled(admin: AdminClient): Promise<boolean> {
  const { error } = await admin.from("products").select("livestock_category_id,livestock_color").limit(0);
  if (isMissingLivestockProductColumns(error)) return false;
  if (error) throw error;
  return true;
}

export async function livestockProductCategories(admin: AdminClient): Promise<LivestockProductCategory[]> {
  const { data: root, error: rootError } = await admin.from("categories")
    .select("id")
    .eq("slug", "livestock")
    .eq("is_active", true)
    .maybeSingle();
  if (rootError) throw rootError;
  if (!root) return [];

  const { data, error } = await admin.from("categories")
    .select("id,slug,name")
    .eq("parent_id", root.id)
    .eq("is_active", true)
    .in("slug", [...LIVESTOCK_CATEGORY_SLUGS])
    .order("sort_order");
  if (error) throw error;
  return (data ?? []) as LivestockProductCategory[];
}
