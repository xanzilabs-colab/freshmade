export type CatalogueFieldValues = {
  name: string;
  description?: string | null;
  brand: string | null;
  sizeLabel: string | null;
  department: string | null;
  category: string | null;
  subcategory?: string | null;
  attributes?: Record<string, string>;
  attributeFields?: CatalogueAttributeField[];
};

export type CatalogueAttributeField = { key: string; label: string; options?: string[] };

export type CatalogueFieldSuggestion = Pick<CatalogueFieldValues, "brand" | "sizeLabel" | "department" | "category"> & {
  index: number;
  subcategory: string | null;
  attributes?: Record<string, string | null>;
};

export const CATALOGUE_ENRICHMENT_BATCH_SIZE = 16;

export function isCatalogueValueMissing(value: string | null | undefined) {
  return !value?.trim() || value.trim().toLowerCase() === "not specified";
}

export function hasMissingCatalogueFields(product: CatalogueFieldValues) {
  return isCatalogueValueMissing(product.brand)
    || isCatalogueValueMissing(product.sizeLabel)
    || isCatalogueValueMissing(product.department)
    || isCatalogueValueMissing(product.category)
    || (product.subcategory !== undefined && isCatalogueValueMissing(product.subcategory))
    || (product.attributeFields ?? []).some((field) => isCatalogueValueMissing(product.attributes?.[field.key]));
}

export function selectCatalogueEnrichmentBatch<T extends CatalogueFieldValues>(products: Iterable<T>) {
  const rows: T[] = [];
  let checked = 0;
  for (const product of products) {
    checked += 1;
    if (hasMissingCatalogueFields(product)) rows.push(product);
    if (rows.length === CATALOGUE_ENRICHMENT_BATCH_SIZE) break;
  }
  return { rows, checked };
}

export function applyCatalogueFieldSuggestions<T extends CatalogueFieldValues>(
  rows: T[],
  suggestions: CatalogueFieldSuggestion[],
): T[] {
  const byIndex = new Map(suggestions.map((suggestion) => [suggestion.index, suggestion]));
  return rows.map((row, index) => {
    const suggestion = byIndex.get(index);
    if (!suggestion) return row;
    const attributes = { ...row.attributes };
    for (const field of row.attributeFields ?? []) {
      const value = suggestion.attributes?.[field.key];
      if (isCatalogueValueMissing(attributes[field.key]) && typeof value === "string" && !isCatalogueValueMissing(value)) {
        attributes[field.key] = value.trim();
      }
    }
    return {
      ...row,
      brand: isCatalogueValueMissing(row.brand) && !isCatalogueValueMissing(suggestion.brand) ? suggestion.brand : row.brand,
      sizeLabel: isCatalogueValueMissing(row.sizeLabel) && !isCatalogueValueMissing(suggestion.sizeLabel) ? suggestion.sizeLabel : row.sizeLabel,
      department: isCatalogueValueMissing(row.department) && !isCatalogueValueMissing(suggestion.department) ? suggestion.department : row.department,
      category: isCatalogueValueMissing(row.category) && !isCatalogueValueMissing(suggestion.category) ? suggestion.category : row.category,
      ...(row.subcategory === undefined
        ? {}
        : {
          subcategory: isCatalogueValueMissing(row.subcategory) && !isCatalogueValueMissing(suggestion.subcategory)
            ? suggestion.subcategory
            : row.subcategory,
        }),
      ...(row.attributes !== undefined || row.attributeFields?.length ? { attributes } : {}),
    };
  });
}
