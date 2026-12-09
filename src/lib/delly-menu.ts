export type DellyMenuProduct = {
  sourceId: string;
  name: string;
  description: string | null;
  menuCategory: string;
  priceCents: number;
  imageUrl: string | null;
  isAvailable: boolean;
  sortOrder: number;
};

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function localizedText(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (!Array.isArray(value)) return null;
  const entries = value.filter(isRecord);
  const preferred = entries.find((entry) => entry.lang === "en-ZA" && typeof entry.value === "string");
  const first = preferred ?? entries.find((entry) => typeof entry.value === "string");
  return typeof first?.value === "string" && first.value.trim() ? first.value.trim() : null;
}

function httpsUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export function parseDellyMenu(input: unknown): DellyMenuProduct[] {
  if (!isRecord(input) || !Array.isArray(input.categories)) {
    throw new Error("delly_menu.json must contain a categories array.");
  }

  const products: DellyMenuProduct[] = [];

  function walk(categories: unknown[], depth = 0) {
    if (depth > 20) throw new Error("delly_menu.json category nesting is too deep.");
    for (const rawCategory of categories) {
      if (!isRecord(rawCategory) || typeof rawCategory.name !== "string" || !rawCategory.name.trim()) {
        throw new Error("delly_menu.json contains a category without a name.");
      }

      const categoryName = rawCategory.name.trim();
      if (categoryName.length > 40) throw new Error(`Menu category exceeds 40 characters: ${categoryName}`);
      const menuCategory = categoryName === "Streetwise" ? "Fried Chicken" : categoryName;
      const categoryProducts = rawCategory.products ?? [];
      const nestedCategories = rawCategory.categories ?? [];
      if (!Array.isArray(categoryProducts) || !Array.isArray(nestedCategories)) {
        throw new Error(`Invalid product or nested category list under ${categoryName}.`);
      }

      for (const rawProduct of categoryProducts) {
        if (!isRecord(rawProduct)) throw new Error(`Invalid product in menu category ${categoryName}.`);
        const name = localizedText(rawProduct.dname) ?? localizedText(rawProduct.name);
        const sourceId = localizedText(rawProduct.id) ?? localizedText(rawProduct.mdmId);
        const item = Array.isArray(rawProduct.items) && isRecord(rawProduct.items[0]) ? rawProduct.items[0] : null;
        const availability = item && Array.isArray(item.availability) && isRecord(item.availability[0])
          ? item.availability[0]
          : null;
        const priceCents = availability?.price;

        if (!name || !sourceId || !item || typeof priceCents !== "number" || !Number.isSafeInteger(priceCents) || priceCents < 1) {
          throw new Error(`Menu item "${name ?? sourceId ?? "unknown"}" is missing a valid price or item ID.`);
        }
        if (rawProduct.isHidden === true || item.isHidden === true) continue;

        const description = localizedText(rawProduct.shortDescription) ?? localizedText(rawProduct.longDescription);
        products.push({
          sourceId,
          name,
          description: description?.slice(0, 500) ?? null,
          menuCategory,
          priceCents,
          imageUrl: httpsUrl(rawProduct.imageName) ?? httpsUrl(localizedText(item.imageName)),
          isAvailable: true,
          sortOrder: typeof rawProduct.displayOrder === "number" && Number.isSafeInteger(rawProduct.displayOrder)
            ? rawProduct.displayOrder
            : products.length,
        });
      }

      walk(nestedCategories, depth + 1);
    }
  }

  walk(input.categories);
  if (products.length === 0) throw new Error("delly_menu.json contains no menu products.");
  return products;
}
