import { supabaseAdmin } from "@/lib/supabase/admin";
import { canManageAdCampaigns } from "@/lib/vendor-menu-policy";

type AdminClient = ReturnType<typeof supabaseAdmin>;

export async function vendorCategorySlugs(
  admin: AdminClient,
  vendorId: string,
  primaryCategoryId: string | null,
): Promise<string[]> {
  const [{ data: categories, error: categoryError }, { data: assignments, error: assignmentError }] = await Promise.all([
    admin.from("categories").select("id,slug,parent_id"),
    admin.from("vendor_category_assignments").select("category_id").eq("vendor_id", vendorId),
  ]);
  if (categoryError) throw categoryError;
  if (assignmentError) throw assignmentError;

  const byId = new Map((categories ?? []).map((category) => [category.id, category]));
  const categoryIds = new Set([
    ...(primaryCategoryId ? [primaryCategoryId] : []),
    ...(assignments ?? []).map((assignment) => assignment.category_id),
  ]);
  const slugs = new Set<string>();
  for (const id of categoryIds) {
    const category = byId.get(id);
    if (!category) continue;
    slugs.add(category.slug);
    if (category.parent_id) {
      const parent = byId.get(category.parent_id);
      if (parent) slugs.add(parent.slug);
    }
  }
  return [...slugs];
}

export async function vendorCanManageAdCampaigns(
  admin: AdminClient,
  vendorId: string,
  primaryCategoryId: string | null,
): Promise<boolean> {
  return canManageAdCampaigns(await vendorCategorySlugs(admin, vendorId, primaryCategoryId));
}
