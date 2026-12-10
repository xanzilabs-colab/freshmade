type CategoryRecord = {
  id: string;
  slug: string;
  parent_id: string | null;
};

const browseCategoryDefinitions = [
  {
    slug: "shisanyama",
    name: "Shisanyama",
    categorySlugs: ["shisanyama-braai", "braai-plates", "slap-chips-sides", "hot-plates", "butcheries"],
  },
  {
    slug: "kotas",
    name: "Kotas",
    categorySlugs: ["street-food-kotas", "kotas", "bunny-chows", "slap-chips"],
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
    slug: "chips",
    name: "Chips",
    categorySlugs: ["fries-chips", "slap-chips", "slap-chips-sides"],
  },
  {
    slug: "offal",
    name: "Offal",
    categorySlugs: ["offal-walkaways", "mogodu-tripe", "walkaways-chicken-feet-heads", "skopo-smiley"],
  },
  {
    slug: "frozen-treats",
    name: "Frozen Treats",
    categorySlugs: ["frozen-treats", "ice-cream-treats"],
  },
  {
    slug: "baked",
    name: "Baked",
    categorySlugs: ["bakeries-cafes", "muffins-cupcakes", "whole-cakes-slices", "fresh-bakes", "bakery-desserts"],
  },
  {
    slug: "desserts",
    name: "Desserts",
    categorySlugs: ["desserts-ice-cream", "dessert-cups"],
  },
  {
    slug: "garden",
    name: "Garden",
    categorySlugs: ["garden-fresh", "groceries-fresh-produce", "home-garden-nurseries", "fresh-veg-herbs", "plants-garden-stuff", "healthy-salads", "fruit-veg-shops"],
  },
  {
    slug: "drinks",
    name: "Drinks",
    categorySlugs: ["drinks-snacks", "beverages-snacks"],
  },
  {
    slug: "alcohol",
    name: "Alcohol",
    categorySlugs: ["liquor-stores", "beer-ciders", "wine-spirits"],
  },
  {
    slug: "livestock",
    name: "Livestock",
    categorySlugs: ["livestock", "live-chicken", "cow", "lamb-sheep", "goat"],
  },
] as const;

export function marketBrowseCategories(categories: CategoryRecord[]) {
  const categoriesBySlug = new Map(categories.map((category) => [category.slug, category]));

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
    };
  });
}
