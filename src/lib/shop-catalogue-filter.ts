type NamedItem = { id: string; name: string };
type NamedCategory = NamedItem & { department_id: string };
type SearchableProduct = {
  name: string;
  description: string | null;
  brand: string | null;
  size_label: string | null;
  barcode: string | null;
  external_id: string | null;
  source_url: string | null;
  department_id: string | null;
  category_id: string | null;
  subcategory_id?: string | null;
};

export function getUniqueCatalogueBrands(products: readonly { brand: string | null }[]): string[] {
  return [...new Set(products.map((product) => product.brand?.trim()).filter((brand): brand is string => Boolean(brand)))]
    .sort((left, right) => left.localeCompare(right));
}

export function getCatalogueProductIdsForBrandRemoval<T extends { id: string; brand: string | null }>(
  products: readonly T[],
  selectedBrands: readonly string[],
  mode: "selected" | "unselected",
): string[] {
  const selected = new Set(selectedBrands);
  return products
    .filter((product) => {
      const isSelected = selected.has(product.brand?.trim() ?? "");
      return mode === "selected" ? isSelected : !isSelected;
    })
    .map((product) => product.id);
}

export function filterShopCatalogueProducts<T extends SearchableProduct>(
  products: T[],
  search: string,
  departmentId: string,
  categoryId: string,
  departments: NamedItem[],
  categories: NamedCategory[],
): T[] {
  const departmentNames = new Map(departments.map((department) => [department.id, department.name]));
  const categoryNames = new Map(categories.map((category) => [category.id, category.name]));
  const query = search.trim().toLowerCase();

  return products.filter((product) => {
    if (departmentId && product.department_id !== departmentId) return false;
    if (categoryId && product.category_id !== categoryId) return false;
    if (!query) return true;
    return [
      product.name,
      product.description,
      product.brand,
      product.size_label,
      product.barcode,
      product.external_id,
      product.source_url,
      product.department_id ? departmentNames.get(product.department_id) : null,
      product.category_id ? categoryNames.get(product.category_id) : null,
    ].some((value) => value?.toLowerCase().includes(query));
  });
}
