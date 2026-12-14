export const MARKETPLACE_SERVICES = [
  {
    id: "food",
    label: "Food",
    title: "Restaurants & fast food",
    detail: "Kotas, plates, burgers and braai",
    categorySlug: "food",
    image: "Kotas",
    colors: ["#ff9a1f", "#ff5f0a"],
    categorySlugs: ["kotas", "wings", "shisanyama", "plates", "burgers", "baked", "desserts", "drinks", "chips"],
  },
  {
    id: "liquor",
    label: "Liquor",
    title: "Liquor",
    detail: "Beer, cider, wine and spirits. 18+",
    categorySlug: "alcohol",
    image: "Alcohol",
    colors: ["#4c6fe0", "#3a3fae"],
    categorySlugs: ["alcohol"],
  },
  {
    id: "hubbly",
    label: "Hubbly",
    title: "Hubbly & shisha",
    detail: "Flavours, coals and foils. 18+",
    categorySlug: "hubbly",
    image: "Hubbly",
    colors: ["#8a55d6", "#4e2a8e"],
    categorySlugs: ["hubbly"],
  },
  {
    id: "spaza",
    label: "Groceries",
    title: "Spaza groceries",
    detail: "Everyday basics from local spazas",
    categorySlug: "spaza",
    image: "Garden",
    colors: ["#1fa97a", "#0b6e52"],
    categorySlugs: ["spaza", "garden", "frozen-treats", "drinks", "chips", "desserts", "baked"],
  },
  {
    id: "chicks",
    label: "Live chickens",
    title: "Live chickens",
    detail: "Free-range and broilers, delivered alive",
    categorySlug: "livestock",
    image: "Livestock",
    colors: ["#d99116", "#9c5b06"],
    categorySlugs: ["livestock"],
  },
  {
    id: "parcel",
    label: "Parcels",
    title: "Send a parcel",
    detail: "Pick up here, drop off there",
    categorySlug: "",
    image: "Parcel",
    colors: ["#0f5a3a", "#072b1b"],
    categorySlugs: [],
  },
] as const;

export type MarketplaceService = (typeof MARKETPLACE_SERVICES)[number];
export type MarketplaceCategory = { slug: string; categoryIds: string[] };

export function marketplaceServiceForCategory(categorySlug?: string) {
  const slug = categorySlug ?? "";
  return MARKETPLACE_SERVICES.find((service) => service.id !== "parcel"
    && (service.categorySlug === categorySlug || new Set<string>(service.categorySlugs).has(slug)));
}

export function marketplaceServiceById(serviceId?: string) {
  return MARKETPLACE_SERVICES.find((service) => service.id === serviceId && service.id !== "parcel");
}

export function marketplaceServiceCategoryIds(service: MarketplaceService, categories: MarketplaceCategory[]) {
  const slugs = new Set<string>([service.categorySlug, ...service.categorySlugs]);
  return [...new Set(categories
    .filter((category) => slugs.has(category.slug))
    .flatMap((category) => category.categoryIds))];
}

export function marketplaceCategoryIdsForSelection(
  categorySlug: string | undefined,
  categories: MarketplaceCategory[],
  serviceId?: string,
) {
  const selectedCategory = categories.find((category) => category.slug === categorySlug);
  const selectedService = marketplaceServiceById(serviceId)
    ?? (categorySlug ? marketplaceServiceForCategory(categorySlug) : undefined);
  const isServiceRoot = Boolean(selectedService && categorySlug === selectedService.categorySlug);
  const categoryIds = selectedService && (!selectedCategory || isServiceRoot)
    ? marketplaceServiceCategoryIds(selectedService, categories)
    : selectedCategory?.categoryIds ?? [];
  if (!serviceId || !selectedService || isServiceRoot) return categoryIds;
  const serviceIds = new Set(marketplaceServiceCategoryIds(selectedService, categories));
  return categoryIds.filter((id) => serviceIds.has(id));
}
