import { supabaseAdmin } from "@/lib/supabase/admin";
import { canManageAdCampaigns } from "@/lib/vendor-menu-policy";

type AdminClient = ReturnType<typeof supabaseAdmin>;

export async function vendorCategorySlugs(
  admin: AdminClient,
  vendorId: string,
  primaryCategoryId: string | null,
): Promise<string[]> {
  const [{ data: categories, error: categoryError }, { data: assignments, error: assignmentError },
    { data: memberships, error: membershipError }] = await Promise.all([
    admin.from("categories").select("id,slug,parent_id"),
    admin.from("vendor_category_assignments").select("category_id").eq("vendor_id", vendorId),
    admin.from("vendor_category_memberships").select("category_id").eq("vendor_id", vendorId).eq("status", "active"),
  ]);
  if (categoryError) throw categoryError;
  if (assignmentError) throw assignmentError;
  if (membershipError) throw membershipError;

  const byId = new Map((categories ?? []).map((category) => [category.id, category]));
  const activeRoots = new Set((memberships ?? []).map((membership) => membership.category_id));
  const categoryIds = new Set<string>();
  for (const assignment of assignments ?? []) {
    const assigned = byId.get(assignment.category_id);
    const rootId = assigned?.parent_id ?? assigned?.id;
    if (rootId && activeRoots.has(rootId)) categoryIds.add(assignment.category_id);
  }
  if (primaryCategoryId) {
    const primary = byId.get(primaryCategoryId);
    const primaryRoot = primary?.parent_id ?? primary?.id;
    if (primaryRoot && activeRoots.has(primaryRoot)) categoryIds.add(primaryCategoryId);
  }
  for (const rootId of activeRoots) categoryIds.add(rootId);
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
