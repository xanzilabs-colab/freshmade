export type ShopVisibilityPrice = {
  type: string;
  duration_days: number | null;
  price_cents: number;
  is_active: boolean;
};

export type ShopVisibilityDiscount = {
  type: string;
  discount_from_days: number;
  discount_percent: number;
  is_active: boolean;
};

export function shopVisibilityPriceCents(
  pricing: readonly ShopVisibilityPrice[],
  discounts: readonly ShopVisibilityDiscount[],
  type: string,
  durationDays: number,
) {
  if (!Number.isInteger(durationDays) || durationDays < 1 || durationDays > 365) return null;
  const custom = durationDays >= 8;
  const row = pricing.find((item) => item.type === type
    && item.is_active
    && item.duration_days === (custom ? null : durationDays));
  if (!row) return null;
  if (!custom) return row.price_cents;
  const discount = discounts
    .filter((item) => item.type === type && item.is_active && item.discount_from_days <= durationDays)
    .sort((a, b) => b.discount_from_days - a.discount_from_days)[0];
  return Math.round(row.price_cents * durationDays * (1 - Number(discount?.discount_percent ?? 0) / 100));
}
