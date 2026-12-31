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
type SortableProduct = SearchableProduct & { price_cents: number };
type NamedSubcategory = NamedItem & { category_id: string };
export type ShopCatalogueSort =
  | "name-asc"
  | "name-desc"
  | "price-asc"
  | "price-desc"
  | "brand-asc"
  | "department-asc"
  | "category-asc";

const catalogueCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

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
  subcategories: NamedSubcategory[] = [],
): T[] {
  const departmentNames = new Map(departments.map((department) => [department.id, department.name]));
  const categoriesById = new Map(categories.map((category) => [category.id, category]));
  const subcategoryNames = new Map(subcategories.map((subcategory) => [subcategory.id, subcategory.name]));
  const query = search.trim().toLowerCase();

  return products.filter((product) => {
    const category = product.category_id ? categoriesById.get(product.category_id) : undefined;
    const productDepartmentId = product.department_id ?? category?.department_id;
    if (departmentId && productDepartmentId !== departmentId) return false;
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
      productDepartmentId ? departmentNames.get(productDepartmentId) : null,
      category?.name,
      product.subcategory_id ? subcategoryNames.get(product.subcategory_id) : null,
    ].some((value) => value?.toLowerCase().includes(query));
  });
}

export function sortShopCatalogueProducts<T extends SortableProduct>(
  products: readonly T[],
  sort: ShopCatalogueSort,
  departments: NamedItem[],
  categories: NamedCategory[],
): T[] {
  const departmentNames = new Map(departments.map((department) => [department.id, department.name]));
  const categoriesById = new Map(categories.map((category) => [category.id, category]));
  const direction = sort === "name-desc" || sort === "price-desc" ? -1 : 1;

  return [...products].sort((left, right) => {
    const leftMissingSubcategory = !left.subcategory_id;
    const rightMissingSubcategory = !right.subcategory_id;
    if (leftMissingSubcategory !== rightMissingSubcategory) {
      return leftMissingSubcategory ? -1 : 1;
    }

    let comparison = 0;
    if (sort === "price-asc" || sort === "price-desc") {
      comparison = left.price_cents - right.price_cents;
    } else if (sort === "brand-asc") {
      comparison = catalogueCollator.compare(left.brand ?? "", right.brand ?? "");
    } else if (sort === "department-asc") {
      const leftDepartmentId = left.department_id ?? (left.category_id ? categoriesById.get(left.category_id)?.department_id : undefined);
      const rightDepartmentId = right.department_id ?? (right.category_id ? categoriesById.get(right.category_id)?.department_id : undefined);
      comparison = catalogueCollator.compare(
        leftDepartmentId ? departmentNames.get(leftDepartmentId) ?? "" : "",
        rightDepartmentId ? departmentNames.get(rightDepartmentId) ?? "" : "",
      );
    } else if (sort === "category-asc") {
      comparison = catalogueCollator.compare(
        left.category_id ? categoriesById.get(left.category_id)?.name ?? "" : "",
        right.category_id ? categoriesById.get(right.category_id)?.name ?? "" : "",
      );
    } else {
      comparison = catalogueCollator.compare(left.name, right.name);
    }

    return comparison * direction || catalogueCollator.compare(left.name, right.name);
  });
}
