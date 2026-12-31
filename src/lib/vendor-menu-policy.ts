export const MANUAL_MENU_CATEGORY_SLUGS = [
  "shisanyama-braai",
  "street-food-kotas",
  "traditional-plates",
  "wings",
  "offal-walkaways",
  "bakeries-cafes",
  "desserts-ice-cream",
  "restaurants-fast-food",
  "local-markets",
  "butcheries",
  "butchery",
  "electronics-accessories",
] as const;

const FOOD_BARCODE_LOOKUP_CATEGORY_SLUGS = new Set([
  "shisanyama-braai",
  "street-food-kotas",
  "traditional-plates",
  "wings",
  "offal-walkaways",
  "bakeries-cafes",
  "desserts-ice-cream",
  "restaurants-fast-food",
  "butcheries",
  "butchery",
]);

export function canLookupProductBarcodes(categorySlugs: Iterable<string>): boolean {
  const slugs = new Set(categorySlugs);
  return slugs.has("electronics-accessories")
    || [...FOOD_BARCODE_LOOKUP_CATEGORY_SLUGS].some((slug) => slugs.has(slug));
}

const departmentPriorities: { categorySlugs: string[]; departments: string[] }[] = [
  { categorySlugs: ["livestock"], departments: ["Meat & Poultry", "Dairy & Eggs", "Fish & Seafood"] },
  { categorySlugs: ["hubbly-products"], departments: ["Vapes & Nicotine (18+)", "Wine, Beer & Spirits (18+)"] },
  { categorySlugs: ["liquor-stores"], departments: ["Wine, Beer & Spirits (18+)", "Drinks & Juices", "Snacks & Sweets"] },
  { categorySlugs: ["home-garden-nurseries"], departments: ["Garden & Pool", "Pet Supplies"] },
  {
    categorySlugs: ["spaza-shops"],
    departments: [
      "Pantry",
      "Drinks & Juices",
      "Coffee, Tea & Hot Drinks",
      "Snacks & Sweets",
      "Bakery",
      "Fresh Produce",
      "Dairy & Eggs",
      "Cleaning & Household",
      "Personal Care",
      "Baby & Mom",
      "Meat & Poultry",
    ],
  },
  {
    categorySlugs: ["groceries-fresh-produce", "groceries-retail"],
    departments: [
      "Fresh Produce",
      "Bakery",
      "Drinks & Juices",
      "Coffee, Tea & Hot Drinks",
      "Dairy & Eggs",
      "Pantry",
      "Meat & Poultry",
      "Frozen",
      "Snacks & Sweets",
      "Cleaning & Household",
      "Personal Care",
      "Baby & Mom",
      "Fish & Seafood",
    ],
  },
];

export function canManageManualMenu(categorySlugs: Iterable<string>): boolean {
  const slugs = new Set(categorySlugs);
  return MANUAL_MENU_CATEGORY_SLUGS.some((slug) => slugs.has(slug));
}

export function canManageLivestockMenu(categorySlugs: Iterable<string>): boolean {
  return new Set(categorySlugs).has("livestock");
}

export function requiresDailyStockTracking(categorySlugs: Iterable<string>, department?: string | null): boolean {
  const slugs = new Set(categorySlugs);
  return department === "gardens_local_market" || slugs.has("local-markets")
    || canManageLivestockMenu(slugs) || !canManageManualMenu(slugs);
}

export function canManageAdCampaigns(categorySlugs: Iterable<string>): boolean {
  return canManageManualMenu(categorySlugs);
}

export function vendorMenuSetupStep(
  hasProducts: boolean,
  manualMenuAllowed: boolean,
  livestockMenuAllowed = false,
): { label: string; href: string } {
  if (manualMenuAllowed) {
    return {
      label: hasProducts ? "Menu items with a photo" : "Add a menu item with a photo",
      href: hasProducts ? "/vendor/menu" : "/vendor/menu/new",
    };
  }
  if (livestockMenuAllowed) {
    return {
      label: hasProducts ? "Live stock listings" : "Add a live stock listing",
      href: hasProducts ? "/vendor/menu" : "/vendor/menu/new",
    };
  }
  return {
    label: hasProducts ? "Catalogue products added" : "Add a product from the catalogue",
    href: hasProducts ? "/vendor/menu" : "/vendor/menu/catalogue",
  };
}

export function rankCatalogueDepartments<T extends { name: string; sort_order: number }>(
  departments: T[],
  categorySlugs: Iterable<string>,
): T[] {
  const slugs = new Set(categorySlugs);
  const priorityNames = departmentPriorities
    .filter((rule) => rule.categorySlugs.some((slug) => slugs.has(slug)))
    .flatMap((rule) => rule.departments);
  const priority = new Map<string, number>();
  for (const name of priorityNames) {
    const key = name.toLocaleLowerCase();
    if (!priority.has(key)) priority.set(key, priority.size);
  }
  return [...departments].sort((a, b) => {
    const rankA = priority.get(a.name.toLocaleLowerCase()) ?? Number.MAX_SAFE_INTEGER;
    const rankB = priority.get(b.name.toLocaleLowerCase()) ?? Number.MAX_SAFE_INTEGER;
    return rankA - rankB || a.sort_order - b.sort_order || a.name.localeCompare(b.name);
  });
}
