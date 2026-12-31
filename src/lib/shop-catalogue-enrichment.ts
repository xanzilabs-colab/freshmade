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

export function isCatalogueValueMissing(value: string | null | undefined) {
  return !value?.trim() || value.trim().toLowerCase() === "not specified";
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
