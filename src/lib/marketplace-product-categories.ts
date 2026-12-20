export type MarketplaceProductCategory = {
  name: string;
  menu_category: string | null;
};

type MarketplaceCategoryAssignment = {
  id: string;
  name: string;
  parent_id: string | null;
};

type MarketplaceVendorCategories = {
  category: MarketplaceCategoryAssignment | null;
  categories: MarketplaceCategoryAssignment[];
  products: MarketplaceProductCategory[];
};

const alcoholicProductPattern = /\b(alcohol|alcoholic|liquor|beer|lager|ale|cider|wine|champagne|spirits?|vodka|whisky|whiskey|gin|rum|brandy|tequila|cocktails?)\b/;

export function isAlcoholicProduct(category: string | null, name: string): boolean {
  return alcoholicProductPattern.test(normalized(`${category ?? ""} ${name}`));
}

const categoryRules: { labels: string[]; products: RegExp }[] = [
  {
    labels: ["groceries", "grocery", "spaza", "pantry"],
    products: /\b(groceries|grocery|spaza|pantry|household|daily essentials)\b/,
  },
  {
    labels: ["hubbly", "shisha"],
    products: /\b(hubbly|shisha|hookah|coals?|foils?|flavours?)\b/,
  },
  {
    labels: ["livestock", "live chickens"],
    products: /\b(livestock|live chickens?|broilers?|poultry|cattle|goats?|sheep|lamb)\b/,
  },
  {
    labels: ["wings"],
    products: /\b(wings?|hotwings?)\b/,
  },
  {
    labels: ["kotas"],
    products: /\b(kotas?|bunny chows?)\b/,
  },
  {
    labels: ["desserts", "dessert"],
    products: /\b(desserts?|cakes?|puddings?|ice creams?|icecream|gelato|sorbet|milkshakes?|sundaes?)\b/,
  },
  {
    labels: ["frozen treats", "frozen"],
    products: /\b(frozen|ice creams?|icecream|gelato|sorbet)\b/,
  },
  {
    labels: ["drinks", "beverages"],
    products: /\b(drinks?|beverages?|juices?|cool ?drinks?|soft drinks?|cold drinks?|sodas?|water|energy drinks?|coffee|teas?|coca cola|coke|pepsi|fanta|sprite|red bull|monster energy|beer|cider|wine)\b/,
  },
  {
    labels: ["chips", "fries"],
    products: /\b(chips?|fries|slap chips|potato wedges)\b/,
  },
  {
    labels: ["baked", "bakes", "bakery"],
    products: /\b(baked|bakes|bakery|bread|cakes?|muffins?|cupcakes?|pastries)\b/,
  },
  {
    labels: ["garden", "produce"],
    products: /\b(garden|produce|fruit|vegetables?|veggies|herbs|plants?)\b/,
  },
  {
    labels: ["plates"],
    products: /\b(plates?|traditional meals?|stews?|pap)\b/,
  },
  {
    labels: ["burgers", "burger"],
    products: /\b(burgers?|burger patties)\b/,
  },
  {
    labels: ["shisanyama", "braai"],
    products: /\b(shisanyama|braai|barbecue|bbq)\b/,
  },
  {
    labels: ["food", "restaurants", "fast food"],
    products: /\b(food|restaurants?|fast food|mains?|meals?|chicken|kotas?|burgers?|wings?|braai|plates?)\b/,
  },
];

function normalized(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function labelMatchesRule(label: string, ruleLabels: string[]): boolean {
  const value = normalized(label);
  return ruleLabels.some((ruleLabel) => {
    const normalizedRuleLabel = normalized(ruleLabel);
    return value === normalizedRuleLabel
      || ` ${value} `.includes(` ${normalizedRuleLabel} `);
  });
}

export function productMatchesMarketplaceCategory(
  product: MarketplaceProductCategory,
  categoryLabels: string[],
): boolean {
  const menuCategory = normalized(product.menu_category ?? "");
  const productText = normalized(`${product.menu_category ?? ""} ${product.name}`);
  if (!productText || categoryLabels.length === 0) return false;

  if (categoryLabels.some((label) => {
    const normalizedLabel = normalized(label);
    return normalizedLabel !== ""
      && (menuCategory === normalizedLabel || ` ${menuCategory} `.includes(` ${normalizedLabel} `));
  })) return true;

  if (categoryLabels.some((label) => labelMatchesRule(label, ["alcohol", "liquor", "beer", "cider", "wine", "spirits"]))
    && isAlcoholicProduct(product.menu_category, product.name)) return true;

  return categoryRules.some((rule) => (
    categoryLabels.some((label) => labelMatchesRule(label, rule.labels))
    && rule.products.test(productText)
  ));
}

export function filterMarketplaceProductsByCategories<T extends MarketplaceProductCategory>(
  products: T[],
  categoryLabels: string[],
): T[] {
  if (categoryLabels.length === 0) return products;
  return products.filter((product) => productMatchesMarketplaceCategory(product, categoryLabels));
}

export function vendorMatchesMarketplaceCategory(
  vendor: MarketplaceVendorCategories,
  categoryLabels: string[],
  categoryIds: string[] = [],
): boolean {
  const matchesAssignment = (category: MarketplaceCategoryAssignment | null) => Boolean(category && (
    categoryIds.includes(category.id)
    || Boolean(category.parent_id && categoryIds.includes(category.parent_id))
    || productMatchesMarketplaceCategory({ name: category.name, menu_category: category.name }, categoryLabels)
  ));

  return matchesAssignment(vendor.category)
    || vendor.categories.some((category) => matchesAssignment(category))
    || vendor.products.some((product) => productMatchesMarketplaceCategory(product, categoryLabels));
}
