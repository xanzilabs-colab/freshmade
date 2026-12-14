export const PARCEL_SERVICE_FEE_CENTS = 600;

export const PARCEL_SIZES = {
  small: { label: "Small", description: "Keys, documents, phone", maxWeightKg: 2, priceCents: 3000 },
  medium: { label: "Medium", description: "Shoebox, clothes", maxWeightKg: 8, priceCents: 4500 },
  large: { label: "Large", description: "Fits on the bike carrier", maxWeightKg: 15, priceCents: 7000 },
} as const;

export type ParcelSize = keyof typeof PARCEL_SIZES;

export function parcelQuote(size: ParcelSize) {
  const parcelPriceCents = PARCEL_SIZES[size].priceCents;
  return {
    parcelPriceCents,
    serviceFeeCents: PARCEL_SERVICE_FEE_CENTS,
    totalCents: parcelPriceCents + PARCEL_SERVICE_FEE_CENTS,
  };
}
