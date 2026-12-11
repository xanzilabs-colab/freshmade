export type MinimumOrderRule = {
  id: string;
  business_name: string;
  minimum_order_cents: number;
};

export type MinimumOrderLine = {
  vendorId: string;
  quantity: number;
  unitPriceCents: number;
};

export type MinimumOrderViolation = {
  vendorId: string;
  businessName: string;
  subtotalCents: number;
  minimumOrderCents: number;
  shortfallCents: number;
};

export function getMinimumOrderViolations(
  lines: MinimumOrderLine[],
  vendors: MinimumOrderRule[],
): MinimumOrderViolation[] {
  const subtotalByVendor = new Map<string, number>();
  for (const line of lines) {
    subtotalByVendor.set(
      line.vendorId,
      (subtotalByVendor.get(line.vendorId) ?? 0) + line.quantity * line.unitPriceCents,
    );
  }

  return vendors.flatMap((vendor) => {
    const subtotalCents = subtotalByVendor.get(vendor.id) ?? 0;
    const shortfallCents = vendor.minimum_order_cents - subtotalCents;
    return shortfallCents > 0
      ? [{
          vendorId: vendor.id,
          businessName: vendor.business_name,
          subtotalCents,
          minimumOrderCents: vendor.minimum_order_cents,
          shortfallCents,
        }]
      : [];
  });
}
