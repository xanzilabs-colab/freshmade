type NamedItem = { id: string; name: string };
type NamedCategory = NamedItem & { department_id: string };
type CatalogueProduct = {
  name: string;
  description: string | null;
  brand: string | null;
  size_label: string | null;
  barcode: string | null;
  external_id: string | null;
  department_id: string | null;
  category_id: string | null;
  subcategory_id?: string | null;
};

export function filterVendorMenuCatalogueProducts<T extends CatalogueProduct>(
  products: T[],
  search: string,
  departmentId: string,
  categoryId: string,
  departments: NamedItem[],
  categories: NamedCategory[],
): T[] {
  const departmentNames = new Map(departments.map((department) => [department.id, department.name]));
  const categoryNames = new Map(categories.map((category) => [category.id, category.name]));
  const query = search.trim().toLocaleLowerCase();

  return products.filter((product) => {
    if (!query) {
      if (departmentId && product.department_id !== departmentId) return false;
      if (categoryId && product.category_id !== categoryId) return false;
      return true;
    }

    return [
      product.name,
      product.description,
      product.brand,
      product.size_label,
      product.barcode,
      product.external_id,
      product.department_id ? departmentNames.get(product.department_id) : null,
      product.category_id ? categoryNames.get(product.category_id) : null,
    ].some((value) => value?.toLocaleLowerCase().includes(query));
  });
}
