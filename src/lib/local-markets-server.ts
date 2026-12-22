import { supabaseAdmin } from "@/lib/supabase/admin";

type AdminClient = ReturnType<typeof supabaseAdmin>;

export type LocalMarketCategory = {
  id: string;
  slug: string;
  name: string;
  parentCategoryId: string;
  parentCategoryName: string;
};

export async function localMarketProductCategories(admin: AdminClient): Promise<LocalMarketCategory[]> {
  const { data, error } = await admin.from("categories")
    .select("id,slug,name,parent_id,is_active,sort_order")
    .eq("is_active", true)
    .order("sort_order").order("name");
  if (error) throw error;

  const categories = data ?? [];
  const root = categories.find((category) => category.slug === "local-markets");
  if (!root) return [];
  const groups = categories.filter((category) => category.parent_id === root.id);
  const groupById = new Map(groups.map((category) => [category.id, category]));
  const groupOrder = new Map(groups.map((category, index) => [category.id, index]));
  const items = categories.flatMap((category) => {
    if (!category.parent_id) return [];
    const parent = groupById.get(category.parent_id);
    return parent ? [{
      id: category.id,
      slug: category.slug,
      name: category.name,
      parentCategoryId: parent.id,
      parentCategoryName: parent.name,
      sortOrder: category.sort_order,
    }] : [];
  });
  return items
    .sort((a, b) => ((groupOrder.get(a.parentCategoryId) ?? Number.MAX_SAFE_INTEGER)
      - (groupOrder.get(b.parentCategoryId) ?? Number.MAX_SAFE_INTEGER))
      || a.sortOrder - b.sortOrder)
    .map((category) => ({
      id: category.id,
      slug: category.slug,
      name: category.name,
      parentCategoryId: category.parentCategoryId,
      parentCategoryName: category.parentCategoryName,
    }));
}
