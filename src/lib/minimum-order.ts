import { MANUAL_MENU_CATEGORY_SLUGS } from "@/lib/vendor-menu-policy";

export type MinimumOrderRule = {
  id: string;
  business_name: string;
  minimum_order_cents: number;
};

export type MinimumOrderCategory = {
  id: string;
  slug: string;
  parent_id: string | null;
};

const FOOD_CATEGORY_SLUGS = new Set(["food", ...MANUAL_MENU_CATEGORY_SLUGS]);
const LIQUOR_CATEGORY_SLUGS = new Set(["alcohol", "liquor-stores", "beer-ciders", "wine-spirits"]);
export const SHOP_MINIMUM_ORDER_CENTS = 10_000;
export const LIQUOR_MINIMUM_ORDER_CENTS = 15_000;
export const FOOD_MINIMUM_ORDER_CENTS = 10_000;

export function minimumOrderFloorForCategorySlugs(categorySlugs: Iterable<string>): number {
  const slugs = new Set(categorySlugs);
  if ([...slugs].some((slug) => LIQUOR_CATEGORY_SLUGS.has(slug))) return LIQUOR_MINIMUM_ORDER_CENTS;
  if ([...slugs].some((slug) => FOOD_CATEGORY_SLUGS.has(slug))) return FOOD_MINIMUM_ORDER_CENTS;
  return SHOP_MINIMUM_ORDER_CENTS;
}

export function categorySlugsForId(
  categoryId: string | null,
  categories: MinimumOrderCategory[],
): Set<string> {
  const categoriesById = new Map(categories.map((category) => [category.id, category]));
  const slugs = new Set<string>();
  const seen = new Set<string>();
  let current = categoryId ? categoriesById.get(categoryId) : undefined;
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    slugs.add(current.slug);
    current = current.parent_id ? categoriesById.get(current.parent_id) : undefined;
  }
  return slugs;
}

export function minimumOrderFloorForCategoryId(
  categoryId: string | null,
  categories: MinimumOrderCategory[],
): number {
  return minimumOrderFloorForCategorySlugs(categorySlugsForId(categoryId, categories));
}

export function effectiveMinimumOrderCents(
  configuredMinimumCents: number,
  categoryId: string | null,
  categories: MinimumOrderCategory[],
): number {
  const categorySlugs = categorySlugsForId(categoryId, categories);
  const isFood = [...categorySlugs].some((slug) => FOOD_CATEGORY_SLUGS.has(slug));
  const isLiquor = [...categorySlugs].some((slug) => LIQUOR_CATEGORY_SLUGS.has(slug));
  const floor = minimumOrderFloorForCategorySlugs(categorySlugs);
  if (isFood) return Math.max(configuredMinimumCents, floor);
  if (isLiquor) return floor;
  return floor;
}

export type MinimumOrderLine = {
  vendorId: string;
  quantity: number;
  unitPriceCents: number;
};

export type MinimumOrderViolation = {
  vendorId: string;
  businessName: string;
  subtotalCents: number;
  minimumOrderCents: number;
  shortfallCents: number;
};

export function getMinimumOrderViolations(
  lines: MinimumOrderLine[],
  vendors: MinimumOrderRule[],
): MinimumOrderViolation[] {
  const subtotalByVendor = new Map<string, number>();
  for (const line of lines) {
    subtotalByVendor.set(
      line.vendorId,
      (subtotalByVendor.get(line.vendorId) ?? 0) + line.quantity * line.unitPriceCents,
    );
  }

  return vendors.flatMap((vendor) => {
    const subtotalCents = subtotalByVendor.get(vendor.id) ?? 0;
    const shortfallCents = vendor.minimum_order_cents - subtotalCents;
    return shortfallCents > 0
      ? [{
          vendorId: vendor.id,
          businessName: vendor.business_name,
          subtotalCents,
          minimumOrderCents: vendor.minimum_order_cents,
          shortfallCents,
        }]
      : [];
  });
}
