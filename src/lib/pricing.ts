export type Promo = {
  id: string;
  type: "percent" | "amount" | "bundle";
  percent_off: number | null;
  amount_off_cents: number | null;
  bundle_price_cents: number | null;
  items: { product_id: string; quantity: number }[];
};
export type PricedLine = { productId: string; qty: number; unitPrice: number; discount: number; promotionId: string | null };
export type DiscountCodePromo = Promo & { discountCode: string };

type LineInput = { productId: string; qty: number; unitPrice: number };

export function priceLines(lines: LineInput[], promos: Promo[]): PricedLine[] {
  const remaining = lines.map((line) => line.qty);
  const discounts = lines.map(() => 0);
  const promotionIds = lines.map(() => null as string | null);
  const bundles = promos.filter((item) => item.type === "bundle" && item.bundle_price_cents);

  for (let iteration = 0; iteration < 50; iteration += 1) {
    let best: { promo: Promo; units: { lineIndex: number; quantity: number; price: number }[]; saving: number; fullPrice: number } | null = null;
    for (const promo of bundles) {
      if (!promo.items.length) continue;
      const available = remaining.slice();
      const units: { lineIndex: number; quantity: number; price: number }[] = [];
      for (const item of promo.items) {
        let needed = item.quantity;
        for (let lineIndex = 0; lineIndex < lines.length && needed > 0; lineIndex += 1) {
          if (lines[lineIndex].productId !== item.product_id || available[lineIndex] < 1) continue;
          const quantity = Math.min(needed, available[lineIndex]);
          units.push({ lineIndex, quantity, price: lines[lineIndex].unitPrice });
          available[lineIndex] -= quantity;
          needed -= quantity;
        }

        if (needed > 0) break;
      }
      if (units.reduce((sum, unit) => sum + unit.quantity, 0) < promo.items.reduce((sum, item) => sum + item.quantity, 0)) continue;
      const fullPrice = units.reduce((sum, unit) => sum + unit.quantity * unit.price, 0);
      const saving = fullPrice - promo.bundle_price_cents!;
      if (saving > 0 && (!best || saving > best.saving)) best = { promo, units, saving, fullPrice };
    }
    if (!best) break;

    let allocated = 0;
    best.units.forEach((unit, index) => {
      const share = index === best!.units.length - 1
        ? best!.saving - allocated
        : Math.floor(best!.saving * unit.quantity * unit.price / best!.fullPrice);
      allocated += share;
      discounts[unit.lineIndex] += share;
      promotionIds[unit.lineIndex] ??= best!.promo.id;
      remaining[unit.lineIndex] -= unit.quantity;
    });
  }

  lines.forEach((line, lineIndex) => {
    const units = remaining[lineIndex];
    let bestPerUnit = 0;
    let bestPromo: string | null = null;
    for (const promo of promos.filter((item) => item.type !== "bundle" && item.items.some((entry) => entry.product_id === line.productId))) {
      const perUnit = promo.type === "percent"
        ? Math.round(line.unitPrice * (promo.percent_off ?? 0) / 100)
        : Math.min(promo.amount_off_cents ?? 0, line.unitPrice - 1);
      if (perUnit > bestPerUnit) {
        bestPerUnit = perUnit;
        bestPromo = promo.id;
      }
    }
    if (bestPerUnit) {
      discounts[lineIndex] += bestPerUnit * units;
      promotionIds[lineIndex] ??= bestPromo;
    }
  });

  return lines.map((line, index) => ({
    ...line,
    discount: Math.min(discounts[index], Math.max(0, (line.unitPrice - 1) * line.qty)),
    promotionId: promotionIds[index],
  }));
}

export function applyDiscountCode(lines: PricedLine[], promo: DiscountCodePromo[]): PricedLine[] {
  const promoByProduct = new Map<string, DiscountCodePromo>();
  for (const discount of promo) {
    for (const item of discount.items) {
      const current = promoByProduct.get(item.product_id);
      const currentSaving = current?.type === "percent"
        ? current.percent_off ?? 0
        : current?.amount_off_cents ?? 0;
      const saving = discount.type === "percent" ? discount.percent_off ?? 0 : discount.amount_off_cents ?? 0;
      if (!current || saving > currentSaving) promoByProduct.set(item.product_id, discount);
    }
  }

  return lines.map((line) => {
    if (line.discount > 0) return line;
    const discount = promoByProduct.get(line.productId);
    if (!discount) return line;
    const perUnit = discount.type === "percent"
      ? Math.round(line.unitPrice * (discount.percent_off ?? 0) / 100)
      : Math.min(discount.amount_off_cents ?? 0, line.unitPrice - 1);
    if (perUnit <= 0) return line;
    return {
      ...line,
      discount: Math.min(perUnit * line.qty, Math.max(0, (line.unitPrice - 1) * line.qty)),
      promotionId: discount.id,
    };
  });
}
