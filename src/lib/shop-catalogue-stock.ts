type CatalogueProduct = {
  id: string;
  name: string;
  brand: string | null;
  size_label: string | null;
  barcode: string | null;
  price_cents: number;
  image_path: string | null;
  department_id: string | null;
  category_id: string | null;
  subcategory_id?: string | null;
};

export type ShopCatalogueStockEntry = {
  product: CatalogueProduct;
  vendorId: string;
  menuProductId: string;
  stockCount: number;
  orderCount?: number;
};

export function withVendorMenuSubcategory(
  product: CatalogueProduct,
  subcategoryId: string | null | undefined,
  subcategoriesById: ReadonlyMap<string, { id: string; category_id: string }>,
  categoriesById: ReadonlyMap<string, { id: string; department_id: string }>,
) {
  const subcategory = subcategoryId ? subcategoriesById.get(subcategoryId) : undefined;
  if (!subcategory) return product;
  const category = categoriesById.get(subcategory.category_id);
  return {
    ...product,
    subcategory_id: subcategory.id,
    ...(category ? { category_id: category.id, department_id: category.department_id } : {}),
  };
}

export function aggregateShopCatalogueStock(entries: readonly ShopCatalogueStockEntry[]) {
  const aggregates = new Map<string, {
    product: CatalogueProduct;
    vendorId: string;
    menuProductId: string;
    selectedVendorStock: number;
    combinedStock: number;
    orderCount: number;
    partnerIds: Set<string>;
  }>();

  for (const entry of entries) {
    if (entry.stockCount <= 0) continue;
    const product = entry.product;
    const identity = product.barcode?.trim()
      ? `barcode:${product.barcode.trim()}`
      : `name:${(product.brand ?? "").trim().toLowerCase()}:${product.name.trim().toLowerCase()}:${(product.size_label ?? "").trim().toLowerCase()}`;
    const taxonomyIdentity = `${product.department_id ?? ""}:${product.category_id ?? ""}:${product.subcategory_id ?? ""}`;
    const current = aggregates.get(`${identity}:taxonomy:${taxonomyIdentity}`);
    const partnerIds = current?.partnerIds ?? new Set<string>();
    partnerIds.add(entry.vendorId);
    aggregates.set(`${identity}:taxonomy:${taxonomyIdentity}`, {
      product: current?.product ?? product,
      vendorId: current?.vendorId ?? entry.vendorId,
      menuProductId: current?.menuProductId ?? entry.menuProductId,
      selectedVendorStock: current?.selectedVendorStock ?? entry.stockCount,
      combinedStock: (current?.combinedStock ?? 0) + entry.stockCount,
      orderCount: (current?.orderCount ?? 0) + (entry.orderCount ?? 0),
      partnerIds,
    });
  }

  return [...aggregates.values()].map(({ partnerIds, ...aggregate }) => ({
    ...aggregate,
    partnerCount: partnerIds.size,
  }));
}
