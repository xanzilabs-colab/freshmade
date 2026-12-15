import type { SupabaseClient } from "@supabase/supabase-js";
import type { ProductOptionGroup } from "@/lib/product-options";

const FOOD_CATEGORY_SLUGS = new Set([
  "shisanyama-braai",
  "braai-plates",
  "slap-chips-sides",
  "street-food-kotas",
  "kotas",
  "bunny-chows",
  "slap-chips",
  "traditional-plates",
  "stews-pap",
  "offal-walkaways",
  "mogodu-tripe",
  "walkaways-chicken-feet-heads",
  "skopo-smiley",
  "restaurants-fast-food",
  "burgers-fast-food-mains",
  "fries-chips",
]);

export async function addAutomaticDrinks(
  admin: SupabaseClient,
  vendorId: string,
  productId: string,
  groups: ProductOptionGroup[],
): Promise<ProductOptionGroup[]> {
  if (groups.length > 0) return groups;
  const { data: vendor, error: vendorError } = await admin.from("vendors")
    .select("category_id,categories!vendors_category_id_fkey(slug,parent_id,parent:categories!categories_parent_id_fkey(slug))")
    .eq("id", vendorId).maybeSingle();
  if (vendorError) throw vendorError;
  const categoryRelation = vendor?.categories as
    | { slug?: string; parent?: { slug?: string } | { slug?: string }[] }
    | { slug?: string; parent?: { slug?: string } | { slug?: string }[] }[]
    | null;
  const category = Array.isArray(categoryRelation) ? categoryRelation[0] : categoryRelation;
  const parentRelation = category?.parent;
  const parent = Array.isArray(parentRelation) ? parentRelation[0] : parentRelation;
  const categorySlug = category?.slug;
  const parentSlug = parent?.slug;
  if (!categorySlug || (!FOOD_CATEGORY_SLUGS.has(categorySlug) && !FOOD_CATEGORY_SLUGS.has(parentSlug ?? ""))) return groups;

  const { data: department, error: departmentError } = await admin.from("shop_catalogue_departments")
    .select("id").eq("name", "Beverages, Juices & Cordials").eq("is_active", true).maybeSingle();
  if (departmentError) throw departmentError;
  if (!department) return groups;
  const { data: drinks, error: drinksError } = await admin.from("shop_catalogue_products")
    .select("id,name,price_cents")
    .eq("department_id", department.id).eq("is_active", true)
    .order("name").limit(6);
  if (drinksError) throw drinksError;
  const options = (drinks ?? []).filter((drink) => drink.id && drink.name && drink.price_cents > 0)
    .map((drink, index) => ({
      id: `auto-drink:${productId}:${drink.id}`,
      name: drink.name,
      price_delta_cents: drink.price_cents,
      sort_order: index,
    }));
  if (!options.length) return groups;
  const automaticGroup: ProductOptionGroup = {
    id: `auto-drinks:${productId}`,
    name: "Drinks",
    selection_type: "multiple",
    is_required: false,
    max_selections: 6,
    sort_order: 999,
    product_options: options,
  };
  return [
    ...groups,
    automaticGroup,
  ];
}
