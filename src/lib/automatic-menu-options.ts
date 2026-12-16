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
  available_for_delivery?: boolean;
  available_for_collection?: boolean;
  product_images?: { path: string; sort_order: number }[];
  product_option_groups?: { is_required: boolean }[];
  shop_catalogue_products?: { size_label: string | null }[] | null;
};

const MAX_OPTIONS_PER_GROUP = 6;
const MAX_RECOMMENDED_SIDES = 8;

export type AutomaticMenuRecommendation = {
  id: string;
  name: string;
  price_cents: number;
  image_path: string;
  available_for_delivery: boolean;
  available_for_collection: boolean;
};

export type SimilarMenuProduct = {
  id: string;
  name: string;
  size_label: string | null;
  price_cents: number;
  image_path: string;
  available_for_delivery: boolean;
  available_for_collection: boolean;
};

function normalized(value: string | null): string {
  return value?.trim().toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() ?? "";
}

export function isAlcoholicProduct(category: string | null, name: string): boolean {
  const value = `${normalized(category)} ${normalized(name)}`;
  return /\b(alcohol|alcoholic|liquor|beer|lager|ale|cider|wine|champagne|spirits?|vodka|whisky|whiskey|gin|rum|brandy|tequila|cocktails?)\b/.test(value);
}

function isBeverage(category: string | null, name: string): boolean {
  const value = `${normalized(category)} ${normalized(name)}`;
  return /\b(drinks?|beverages?|juices?|cool ?drinks?|soft drinks?|cold drinks?|sodas?|water|energy drinks?|coffee|teas?|coca cola|coke|pepsi|fanta|sprite|red bull|monster energy)\b/.test(value);
}

function isDessertOrFrozenTreat(category: string | null, name: string): boolean {
  const value = `${normalized(category)} ${normalized(name)}`;
  return /\b(desserts?|ice creams?|icecream|gelato|sorbet|frozen treats?|frozen desserts?|milkshakes?|sundaes?)\b/.test(value);
}

function getAddonGroup(category: string | null): "Drinks" | "Sides" | null {
  const value = normalized(category);
  if (/\b(drinks?|beverages?|juices?|cool ?drinks?|soft drinks?|cold drinks?|sodas?)\b/.test(value)) return "Drinks";
  if (/\b(sides?|side dishes|accompaniments?|extras?)\b/.test(value)) return "Sides";
  return null;
}

export function buildAutomaticMenuOptionGroups(
  productId: string,
  menu: MenuAddon[],
  productCategory?: string | null,
  productName?: string,
): ProductOptionGroup[] {
  const currentProduct = menu.find((item) => item.id === productId);
  const targetCategory = productCategory ?? currentProduct?.menu_category ?? null;
  const targetName = productName ?? currentProduct?.name ?? "";
  if (isBeverage(targetCategory, targetName) || isDessertOrFrozenTreat(targetCategory, targetName)) return [];

  // Automatic side groups are paused; side products are surfaced as image-based recommendations instead.
  const product_options = menu
    .filter((item) => item.id !== productId
      && item.is_available
      && (!item.track_stock || (item.stock_count ?? 0) > 0)
      && Number.isSafeInteger(item.price_cents)
      && item.price_cents >= 0
      && !isAlcoholicProduct(item.menu_category, item.name)
      && !isDessertOrFrozenTreat(item.menu_category, item.name)
      && getAddonGroup(item.menu_category) === "Drinks")
    .slice(0, MAX_OPTIONS_PER_GROUP)
    .map((item, index) => ({
      id: `auto-menu:${productId}:drinks:${item.id}`,
      name: item.name,
      price_delta_cents: item.price_cents,
      sort_order: index,
    }));

  return product_options.length
    ? [{
      id: `auto-menu:${productId}:drinks`,
      name: "Drinks",
      selection_type: "multiple",
      is_required: false,
      max_selections: MAX_OPTIONS_PER_GROUP,
      sort_order: 999,
      product_options,
    }]
    : [];
}

export function buildAutomaticMenuRecommendations(
  productId: string,
  menu: MenuAddon[],
  productCategory?: string | null,
  productName?: string,
): AutomaticMenuRecommendation[] {
  const currentProduct = menu.find((item) => item.id === productId);
  const targetCategory = productCategory ?? currentProduct?.menu_category ?? null;
  const targetName = productName ?? currentProduct?.name ?? "";
  if (
    isBeverage(targetCategory, targetName)
    || isDessertOrFrozenTreat(targetCategory, targetName)
    || isAlcoholicProduct(targetCategory, targetName)
  ) return [];

  return menu.flatMap((item) => {
    const imagePath = item.product_images?.slice().sort((a, b) => a.sort_order - b.sort_order)[0]?.path;
    if (
      item.id === productId
      || !item.is_available
      || (item.track_stock && (item.stock_count ?? 0) <= 0)
      || !Number.isSafeInteger(item.price_cents)
      || item.price_cents < 0
      || isAlcoholicProduct(item.menu_category, item.name)
      || isDessertOrFrozenTreat(item.menu_category, item.name)
      || getAddonGroup(item.menu_category) !== "Sides"
      || item.product_option_groups?.some((group) => group.is_required)
      || !imagePath
      || (!item.available_for_delivery && !item.available_for_collection)
    ) return [];
    return [{
      id: item.id,
      name: item.name,
      price_cents: item.price_cents,
      image_path: imagePath,
      available_for_delivery: item.available_for_delivery ?? false,
      available_for_collection: item.available_for_collection ?? false,
    }];
  }).slice(0, MAX_RECOMMENDED_SIDES);
}

export function buildSimilarMenuProducts(
  productId: string,
  menu: MenuAddon[],
  productCategory?: string | null,
): SimilarMenuProduct[] {
  const currentProduct = menu.find((item) => item.id === productId);
  const targetCategory = normalized(productCategory ?? currentProduct?.menu_category ?? null);
  if (!targetCategory) return [];

  return menu.flatMap((item) => {
    const imagePath = item.product_images?.slice().sort((a, b) => a.sort_order - b.sort_order)[0]?.path;
    if (
      item.id === productId
      || normalized(item.menu_category) !== targetCategory
      || !item.is_available
      || (item.track_stock && (item.stock_count ?? 0) <= 0)
      || !Number.isSafeInteger(item.price_cents)
      || item.price_cents < 0
      || !imagePath
      || (!item.available_for_delivery && !item.available_for_collection)
    ) return [];
    return [{
      id: item.id,
      name: item.name,
      size_label: item.shop_catalogue_products?.[0]?.size_label ?? null,
      price_cents: item.price_cents,
      image_path: imagePath,
      available_for_delivery: item.available_for_delivery ?? false,
      available_for_collection: item.available_for_collection ?? false,
    }];
  }).slice(0, 20);
}

export function appendAutomaticMenuOptionGroups(
  manualGroups: ProductOptionGroup[],
  automaticGroups: ProductOptionGroup[],
) {
  const manualGroupNames = new Set(manualGroups.map((group) => normalized(group.name)));
  return [
    ...manualGroups,
    ...automaticGroups.filter((group) => !manualGroupNames.has(normalized(group.name))),
  ];
}

export function createAutomaticMenuOptionLoader(admin: ReturnType<typeof supabaseAdmin>) {
  const menuByVendor = new Map<string, Promise<MenuAddon[]>>();

  return async (vendorId: string, productId: string, groups: ProductOptionGroup[]) => {
    let menu = menuByVendor.get(vendorId);
    if (!menu) {
      menu = (async () => {
        const { data, error } = await admin.from("products")
          .select("id,name,menu_category,price_cents,is_available,track_stock,stock_count,available_for_delivery,available_for_collection,product_images(path,sort_order),product_option_groups(is_required),shop_catalogue_products(size_label)")
          .eq("vendor_id", vendorId)
          .eq("is_available", true)
          .is("deleted_at", null)
          .order("name");
        if (error) throw error;
        return (data ?? []) as MenuAddon[];
      })();
      menuByVendor.set(vendorId, menu);
    }

    const menuItems = await menu;
    return {
      optionGroups: appendAutomaticMenuOptionGroups(groups, buildAutomaticMenuOptionGroups(productId, menuItems)),
      recommendedProducts: buildAutomaticMenuRecommendations(productId, menuItems),
      similarProducts: buildSimilarMenuProducts(productId, menuItems),
    };
  };
}
