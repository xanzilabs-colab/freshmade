export type NearbyStockProduct = {
  catalogue_product_id: string | null;
  track_stock: boolean;
  stock_count: number | null;
  is_available: boolean;
  distance_m: number | null;
};

export function aggregateNearbyCatalogueStock(
  products: readonly NearbyStockProduct[],
  radiusMeters: number,
) {
  const totals = new Map<string, number>();
  for (const product of products) {
    if (
      !product.catalogue_product_id
      || !product.track_stock
      || !product.is_available
      || product.stock_count === null
      || product.stock_count <= 0
      || product.distance_m === null
      || product.distance_m > radiusMeters
    ) continue;
    totals.set(
      product.catalogue_product_id,
      (totals.get(product.catalogue_product_id) ?? 0) + product.stock_count,
    );
  }
  return totals;
}
