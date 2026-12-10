export const MENU_CATEGORY_OPTIONS = [
  "Main Meals",
  "Chickens",
  "Kotas",
  "Platters",
  "Combos",
  "Sides",
  "Drinks",
  "Snacks",
  "Baked Goods",
  "Fresh Produce",
  "Desserts",
  "Other",
] as const;

export const CUSTOM_MENU_CATEGORY = "__custom__";

export function menuCategoryOptions(existingCategories: string[] = []) {
  return Array.from(new Set([
    ...MENU_CATEGORY_OPTIONS,
    ...existingCategories.map((category) => category.trim()).filter(Boolean),
  ]));
}

export function groupByMenuCategory<T extends { menu_category?: string | null }>(items: T[]) {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const category = item.menu_category?.trim() || "Other";
    const group = groups.get(category);
    if (group) group.push(item);
    else groups.set(category, [item]);
  }
  return Array.from(groups, ([category, products]) => ({ category, products }));
}
