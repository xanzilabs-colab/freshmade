export type Promo = {
  id: string;
  type: "percent" | "amount" | "bundle";
  percent_off: number | null;
  amount_off_cents: number | null;
  bundle_price_cents: number | null;
  items: { product_id: string; quantity: number }[];
};
export type PricedLine = { productId: string; qty: number; unitPrice: number; discount: number; promotionId: string | null };

export function priceLines(lines: { productId: string; qty: number; unitPrice: number }[], promos: Promo[]): PricedLine[] {
  const remaining = new Map(lines.map((line) => [line.productId, line.qty]));
  const price = new Map(lines.map((line) => [line.productId, line.unitPrice]));
  const discounts = new Map(lines.map((line) => [line.productId, { cents: 0, promo: null as string | null }]));
  const bundles = promos.filter((item) => item.type === "bundle" && item.bundle_price_cents);
  for (let iteration = 0; iteration < 50; iteration += 1) {
    let best: { promo: Promo; saving: number; fullPrice: number } | null = null;
    for (const promo of bundles) {
      if (!promo.items.length || !promo.items.every((item) => price.has(item.product_id) && (remaining.get(item.product_id) ?? 0) >= item.quantity)) continue;
      const fullPrice = promo.items.reduce((sum, item) => sum + item.quantity * price.get(item.product_id)!, 0);
      const saving = fullPrice - promo.bundle_price_cents!;
      if (saving > 0 && (!best || saving > best.saving)) best = { promo, saving, fullPrice };
    }
    if (!best) break;
    let allocated = 0;
    best.promo.items.forEach((item, index) => {
      const share = index === best!.promo.items.length - 1
        ? best!.saving - allocated
        : Math.round(best!.saving * item.quantity * price.get(item.product_id)! / best!.fullPrice);
      allocated += share;
      const discount = discounts.get(item.product_id)!;
      discount.cents += share;
      discount.promo ??= best!.promo.id;
      remaining.set(item.product_id, remaining.get(item.product_id)! - item.quantity);
    });
  }
  for (const line of lines) {
    const units = remaining.get(line.productId) ?? 0;
    let bestPerUnit = 0;
    let bestPromo: string | null = null;
    for (const promo of promos.filter((item) => item.type !== "bundle" && item.items.some((entry) => entry.product_id === line.productId))) {
      const perUnit = promo.type === "percent"
        ? Math.round(line.unitPrice * (promo.percent_off ?? 0) / 100)
        : Math.min(promo.amount_off_cents ?? 0, line.unitPrice - 1);
      if (perUnit > bestPerUnit) { bestPerUnit = perUnit; bestPromo = promo.id; }
    }
    if (bestPerUnit) {
      const discount = discounts.get(line.productId)!;
      discount.cents += bestPerUnit * units;
      discount.promo ??= bestPromo;
    }
  }
  return lines.map((line) => {
    const discount = discounts.get(line.productId)!;
    return { ...line, discount: Math.min(discount.cents, Math.max(0, (line.unitPrice - 1) * line.qty)), promotionId: discount.promo };
  });
}
