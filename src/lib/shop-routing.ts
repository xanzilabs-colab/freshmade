export type RoutingSettings = {
  stopPenaltyMinutes: number;
  costPerKmMinutes: number;
  maxStops: number;
  maxDetourKm: number;
  boostBonusCapPercent: number;
};

export type RoutingCandidate = {
  id: string;
  stock: Record<string, number>;
  distanceKm: number;
  boosted: boolean;
};

export type RoutingBasketLine = {
  productId: string;
  quantity: number;
};

export type ShopRoutingResult = {
  vendorIds: string[];
  assigned: Record<string, string[]>;
  totalCost: number;
  totalDistanceKm: number;
};

function subsets<T>(items: T[], maxSize: number): T[][] {
  const result: T[][] = [];
  const visit = (start: number, selected: T[]) => {
    if (selected.length > 0) result.push([...selected]);
    if (selected.length === maxSize) return;
    for (let index = start; index < items.length; index++) visit(index + 1, [...selected, items[index]]);
  };
  visit(0, []);
  return result;
}

function coversBasket(candidates: RoutingCandidate[], basket: RoutingBasketLine[]) {
  const combined = new Map<string, number>();
  for (const candidate of candidates) {
    for (const line of basket) {
      combined.set(line.productId, (combined.get(line.productId) ?? 0) + Math.max(0, candidate.stock[line.productId] ?? 0));
    }
  }
  return basket.every((line) => (combined.get(line.productId) ?? 0) >= line.quantity);
}

export function chooseShopRouting(
  candidates: RoutingCandidate[],
  basket: RoutingBasketLine[],
  settings: RoutingSettings,
): ShopRoutingResult | null {
  const validCandidates = candidates.filter((candidate) => candidate.distanceKm >= 0);
  let best: (ShopRoutingResult & { stopCount: number }) | null = null;

  for (const set of subsets(validCandidates, settings.maxStops)) {
    if (!coversBasket(set, basket)) continue;
    const totalDistance = set.reduce((sum, candidate) => sum + candidate.distanceKm, 0);
    if (totalDistance > settings.maxDetourKm) continue;

    const assigned: Record<string, string[]> = {};
    for (const line of basket) {
      for (const candidate of set) {
        if ((candidate.stock[line.productId] ?? 0) >= line.quantity) {
          (assigned[candidate.id] ??= []).push(line.productId);
          break;
        }
      }
    }

    const boostBonus = set.filter((candidate) => candidate.boosted).length
      ? set.reduce((sum, candidate) => sum + (candidate.boosted ? 1 : 0), 0)
        / set.length
        * Math.min(settings.boostBonusCapPercent, 100)
        / 100
      : 0;
    const totalCost =
      set.reduce((sum, candidate) => sum + candidate.distanceKm * settings.costPerKmMinutes, 0)
      + set.length * settings.stopPenaltyMinutes
      - boostBonus;

    if (!best
      || totalCost < best.totalCost
      || (totalCost === best.totalCost && set.length < best.stopCount)
      || (totalCost === best.totalCost && set.length === best.stopCount
        && totalDistance < best.totalDistanceKm)) {
      best = {
        vendorIds: set.map((candidate) => candidate.id),
        assigned,
        totalCost,
        totalDistanceKm: totalDistance,
        stopCount: set.length,
      };
    }
  }

  return best ? {
    vendorIds: best.vendorIds,
    assigned: best.assigned,
    totalCost: best.totalCost,
    totalDistanceKm: best.totalDistanceKm,
  } : null;
}
