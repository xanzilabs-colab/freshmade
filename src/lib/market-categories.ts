type CategoryRecord = {
  id: string;
  slug: string;
  name?: string;
  parent_id: string | null;
};

export type CatalogueDepartmentRecord = {
  id: string;
  name: string;
  sort_order?: number;
};

export type CatalogueCategoryRecord = {
  id: string;
  department_id: string;
  name: string;
  sort_order?: number;
};

const browseCategoryDefinitions = [
  {
    slug: "food",
    name: "Food",
    categorySlugs: [
      "shisanyama-braai", "street-food-kotas", "traditional-plates",
      "offal-walkaways", "bakeries-cafes", "desserts-ice-cream",
      "restaurants-fast-food", "braai-plates", "kotas", "stews-pap",
      "mogodu-tripe", "walkaways-chicken-feet-heads", "skopo-smiley",
      "muffins-cupcakes", "whole-cakes-slices", "dessert-cups",
      "burgers-fast-food-mains", "fries-chips",
    ],
  },
  {
    slug: "desserts",
    name: "Desserts",
    categorySlugs: ["desserts-ice-cream", "dessert-cups"],
  },
  {
    slug: "kotas",
    name: "Kotas",
    categorySlugs: ["street-food-kotas", "kotas", "bunny-chows", "slap-chips"],
  },
  {
    slug: "drinks",
    name: "Drinks",
    categorySlugs: ["drinks-snacks", "beverages-snacks"],
  },
  {
    slug: "frozen-treats",
    name: "Frozen Treats",
    categorySlugs: ["frozen-treats", "ice-cream-treats"],
  },
  {
    slug: "alcohol",
    name: "Alcohol",
    categorySlugs: ["liquor-stores", "beer-ciders", "wine-spirits"],
  },
  {
    slug: "chips",
    name: "Chips",
    categorySlugs: ["fries-chips", "slap-chips", "slap-chips-sides"],
  },
  {
    slug: "wings",
    name: "Wings",
    categorySlugs: ["braai-plates"],
  },
  {
    slug: "shisanyama",
    name: "Shisanyama",
    categorySlugs: ["shisanyama-braai", "slap-chips-sides", "hot-plates", "butcheries"],
  },
  {
    slug: "plates",
    name: "Plates",
    categorySlugs: ["traditional-plates", "stews-pap"],
  },
  {
    slug: "burgers",
    name: "Burgers",
    categorySlugs: ["restaurants-fast-food", "burgers-fast-food-mains"],
  },
  {
    slug: "baked",
    name: "Baked",
    categorySlugs: ["bakeries-cafes", "muffins-cupcakes", "whole-cakes-slices", "fresh-bakes", "bakery-desserts"],
  },
  {
    slug: "garden",
    name: "Garden",
    categorySlugs: ["garden-fresh", "groceries-fresh-produce", "home-garden-nurseries", "fresh-veg-herbs", "plants-garden-stuff", "healthy-salads", "fruit-veg-shops"],
  },
  {
    slug: "livestock",
    name: "Livestock",
    categorySlugs: ["livestock", "live-chicken", "cow", "lamb-sheep", "goat"],
  },
  {
    slug: "spaza",
    name: "Spaza & Groceries",
    categorySlugs: ["spaza-shops", "spaza-pantry", "spaza-drinks-snacks", "spaza-household"],
  },
  {
    slug: "hubbly",
    name: "Hubbly",
    categorySlugs: ["hubbly-products", "hubbly-devices", "hubbly-accessories"],
  },
] as const;

export function marketBrowseCategories(
  categories: CategoryRecord[],
  catalogueDepartments: CatalogueDepartmentRecord[] = [],
  catalogueCategories: CatalogueCategoryRecord[] = [],
) {
  const categoriesBySlug = new Map(categories.map((category) => [category.slug, category]));
  const catalogueCategoriesByDepartment = new Map<string, CatalogueCategoryRecord[]>();
  for (const catalogueCategory of catalogueCategories) {
    const departmentCategories = catalogueCategoriesByDepartment.get(catalogueCategory.department_id) ?? [];
    departmentCategories.push(catalogueCategory);
    catalogueCategoriesByDepartment.set(catalogueCategory.department_id, departmentCategories);
  }

  return browseCategoryDefinitions.map((definition) => {
    const categoryIds = new Set(
      definition.categorySlugs.flatMap((slug) => {
        const category = categoriesBySlug.get(slug);
        return category ? [category.id] : [];
      }),
    );

    let addedDescendant = true;
    while (addedDescendant) {
      addedDescendant = false;
      for (const category of categories) {
        if (category.parent_id && categoryIds.has(category.parent_id) && !categoryIds.has(category.id)) {
          categoryIds.add(category.id);
          addedDescendant = true;
        }
      }
    }

    return {
      id: definition.slug,
      slug: definition.slug,
      name: definition.name,
      parent_id: null,
      categoryIds: [...categoryIds],
      departments: (() => {
        const catalogueDepartmentNames = definition.slug === "alcohol"
          ? ["Liquor, Beer & Wine"]
          : definition.slug === "hubbly"
            ? ["Hubbly"]
            : definition.slug === "livestock"
              ? ["Live Poultry"]
              : definition.slug === "spaza"
                ? [
                  "Bakery",
                  "Beverages, Juices & Cordials",
                  "Fresh Produce",
                  "Meat & Seafood",
                  "Dairy & Eggs",
                  "Pantry & Dry Goods",
                  "Household & Cleaning",
                  "Personal Care",
                  "Snacks & Sweets",
                  "Baby",
                  "Pets",
                  "Coffee, Tea & Hot Drinks",
                  "Maize",
                  "Home & Garden",
                  "Electronics",
                  "Other",
                ]
                : definition.slug === "food"
                  ? [
                    "Bakery",
                    "Beverages, Juices & Cordials",
                    "Frozen Foods",
                    "Snacks & Sweets",
                    "Meat & Seafood",
                    "Dairy & Eggs",
                    "Coffee, Tea & Hot Drinks",
                    "Maize",
                  ]
                  : [];
        const mappedCatalogueDepartments = catalogueDepartments
          .filter((department) => catalogueDepartmentNames.includes(department.name))
          .map((department) => ({
            id: department.id,
            slug: department.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
            name: department.name,
            parent_id: null,
            subcategories: (catalogueCategoriesByDepartment.get(department.id) ?? [])
              .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name))
              .map((category) => ({
                id: category.id,
                slug: category.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
                name: category.name,
                parent_id: department.id,
                subcategories: category.name === "Spirits"
                  ? [
                    { id: "spirits-gin", slug: "gin", name: "Gin", parent_id: category.id },
                    { id: "spirits-vodka", slug: "vodka", name: "Vodka", parent_id: category.id },
                    { id: "spirits-cognac", slug: "cognac", name: "Cognac", parent_id: category.id },
                    { id: "spirits-whisky", slug: "whisky", name: "Whisky", parent_id: category.id },
                    { id: "spirits-brandy", slug: "brandy", name: "Brandy", parent_id: category.id },
                    { id: "spirits-rum", slug: "rum", name: "Rum", parent_id: category.id },
                    { id: "spirits-tequila", slug: "tequila", name: "Tequila", parent_id: category.id },
                    { id: "spirits-liqueur", slug: "liqueur", name: "Liqueur", parent_id: category.id },
                  ]
                  : [],
              })),
          }));
        if (mappedCatalogueDepartments.length > 0) return mappedCatalogueDepartments;
        return categories
          .filter((category) => categoryIds.has(category.id) && category.name)
          .map((category) => ({
            id: category.id,
            slug: category.slug,
            name: category.name as string,
            parent_id: category.parent_id,
          }));
      })(),
    };
  });
}
