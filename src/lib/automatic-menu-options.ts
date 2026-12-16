import { supabaseAdmin } from "@/lib/supabase/admin";
import type { ProductOptionGroup } from "@/lib/product-options";

type MenuAddon = {
  id: string;
  name: string;
  menu_category: string | null;
  price_cents: number;
  is_available: boolean;
  track_stock: boolean;
  stock_count: number | null;
};

const MAX_OPTIONS_PER_GROUP = 6;

function getAddonGroup(category: string | null): "Drinks" | "Sides" | null {
  const normalized = category?.trim().toLowerCase() ?? "";
  if (/\b(drinks?|beverages?|juices?)\b/.test(normalized)) return "Drinks";
  if (/\b(sides?|side dishes|accompaniments?)\b/.test(normalized)) return "Sides";
  return null;
}

export function buildAutomaticMenuOptionGroups(productId: string, menu: MenuAddon[]): ProductOptionGroup[] {
  return (["Drinks", "Sides"] as const).flatMap((groupName, groupIndex) => {
    const product_options = menu
      .filter((item) => item.id !== productId
        && item.is_available
        && (!item.track_stock || (item.stock_count ?? 0) > 0)
        && Number.isSafeInteger(item.price_cents)
        && item.price_cents >= 0
        && getAddonGroup(item.menu_category) === groupName)
      .slice(0, MAX_OPTIONS_PER_GROUP)
      .map((item, index) => ({
        id: `auto-menu:${productId}:${groupName.toLowerCase()}:${item.id}`,
        name: item.name,
        price_delta_cents: item.price_cents,
        sort_order: index,
      }));

    return product_options.length
      ? [{
        id: `auto-menu:${productId}:${groupName.toLowerCase()}`,
        name: groupName,
        selection_type: "multiple" as const,
        is_required: false,
        max_selections: MAX_OPTIONS_PER_GROUP,
        sort_order: 999 + groupIndex,
        product_options,
      }]
      : [];
  });
}

export function createAutomaticMenuOptionLoader(admin: ReturnType<typeof supabaseAdmin>) {
  const menuByVendor = new Map<string, Promise<MenuAddon[]>>();

  return async (vendorId: string, productId: string, groups: ProductOptionGroup[]): Promise<ProductOptionGroup[]> => {
    if (groups.length) return groups;

    let menu = menuByVendor.get(vendorId);
    if (!menu) {
      menu = (async () => {
        const { data, error } = await admin.from("products")
          .select("id,name,menu_category,price_cents,is_available,track_stock,stock_count")
          .eq("vendor_id", vendorId)
          .eq("is_available", true)
          .is("deleted_at", null)
          .order("name");
        if (error) throw error;
        return (data ?? []) as MenuAddon[];
      })();
      menuByVendor.set(vendorId, menu);
    }

    return [...groups, ...buildAutomaticMenuOptionGroups(productId, await menu)];
  };
}
