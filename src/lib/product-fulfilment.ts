export type FulfilmentMethod = "delivery" | "collection";

type VendorFulfilment = {
  accepts_delivery: boolean;
  accepts_collection: boolean;
};

type ProductFulfilment = {
  available_for_delivery: boolean;
  available_for_collection: boolean;
};

export function supportsProductFulfilment(
  product: ProductFulfilment,
  vendor: VendorFulfilment,
  method: FulfilmentMethod,
) {
  return method === "delivery"
    ? product.available_for_delivery && vendor.accepts_delivery
    : product.available_for_collection && vendor.accepts_collection;
}
