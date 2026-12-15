export type CatalogueFieldValues = {
  name: string;
  brand: string | null;
  sizeLabel: string | null;
  department: string | null;
  category: string | null;
};

export type CatalogueFieldSuggestion = Pick<CatalogueFieldValues, "brand" | "sizeLabel" | "department" | "category"> & { index: number };

function isBlank(value: string | null) {
  return !value?.trim();
}

export function applyCatalogueFieldSuggestions<T extends CatalogueFieldValues>(
  rows: T[],
  suggestions: CatalogueFieldSuggestion[],
): T[] {
  const byIndex = new Map(suggestions.map((suggestion) => [suggestion.index, suggestion]));
  return rows.map((row, index) => {
    const suggestion = byIndex.get(index);
    if (!suggestion) return row;
    return {
      ...row,
      brand: isBlank(row.brand) ? suggestion.brand : row.brand,
      sizeLabel: isBlank(row.sizeLabel) ? suggestion.sizeLabel : row.sizeLabel,
      department: isBlank(row.department) ? suggestion.department : row.department,
      category: isBlank(row.category) ? suggestion.category : row.category,
    };
  });
}
