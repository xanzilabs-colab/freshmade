export const MARKETPLACE_SERVICES = [
  {
    id: "food",
    label: "Food",
    title: "Restaurants & fast food",
    detail: "Kotas, plates, burgers and braai",
    categorySlug: "food",
    image: "Kotas",
    categorySlugs: ["kotas", "wings", "shisanyama", "plates", "burgers", "baked", "desserts", "drinks", "chips", "frozen-treats"],
  },
  {
    id: "local-markets",
    label: "Local Markets",
    title: "Local Markets",
    detail: "Fresh fruit and vegetable bundles from street vendors",
    categorySlug: "local-markets",
    image: "Garden",
    categorySlugs: ["local-markets"],
  },
  {
    id: "liquor",
    label: "Liquor",
    title: "Liquor",
    detail: "Beer, cider, wine and spirits. 18+",
    categorySlug: "alcohol",
    image: "Alcohol",
    categorySlugs: ["alcohol"],
  },
  {
    id: "hubbly",
    label: "Hubbly",
    title: "Hubbly & shisha",
    detail: "Flavours, coals and foils. 18+",
    categorySlug: "hubbly",
    image: "Hubbly",
    categorySlugs: ["hubbly"],
  },
  {
    id: "spaza",
    label: "Groceries",
    title: "Spaza groceries",
    detail: "Everyday basics from local spazas",
    categorySlug: "spaza",
    image: "Grocery",
    categorySlugs: ["spaza", "garden"],
  },
  {
    id: "chicks",
    label: "Live Stock",
    title: "Live Stock",
    detail: "Live chickens, goats, and sheep from local sellers",
    categorySlug: "livestock",
    image: "Live chickens",
    categorySlugs: ["livestock"],
  },
  {
    id: "parcel",
    label: "Parcels",
    title: "Send a parcel",
    detail: "Pick up here, drop off there",
    categorySlug: "",
    image: "Parcel",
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
