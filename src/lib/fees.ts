export type Band = {
  max_m: number;
  fee_cents?: number;
  min_m?: number;
  min_fee_cents?: number;
  max_fee_cents?: number;
};

export const DELIVERY_ZONE_MAX_METERS = 10_000;

export function serviceFeeCents(foodSubtotalCents: number): number {
  if (!Number.isFinite(foodSubtotalCents) || foodSubtotalCents < 0) return 0;
  return Math.min(Math.round(foodSubtotalCents * 0.08), 1_500);
}

export function deliveryFeeCents(distanceM: number | null): number | null {
  if (distanceM === null || !Number.isFinite(distanceM) || distanceM < 0 || distanceM > DELIVERY_ZONE_MAX_METERS) return null;
  const distanceKm = distanceM / 1_000;
  if (distanceKm <= 3) return 1_200;
  if (distanceKm <= 6) return Math.min(1_200 + Math.round((distanceKm - 3) * 250), 2_000);
  return Math.min(2_000 + Math.round((distanceKm - 6) * 300), 3_200);
}

export function legFee(distanceM: number | null, bands: Band[]): number | null {
  if (distanceM === null || !Number.isFinite(distanceM) || distanceM < 0) return null;
  const band = [...bands].sort((a, b) => a.max_m - b.max_m).find((candidate) => distanceM <= candidate.max_m);
  if (!band) return null;
  if (band.min_fee_cents !== undefined && band.max_fee_cents !== undefined) {
    const startM = band.min_m ?? 0;
    const progress = Math.min(1, Math.max(0, (distanceM - startM) / (band.max_m - startM)));
    return Math.round(band.min_fee_cents + (band.max_fee_cents - band.min_fee_cents) * progress);
  }
  return band.fee_cents ?? null;
}

export function minimumLegFeeCents(bands: Band[]): number | null {
  const minimums = bands.flatMap((band) => {
    if (band.min_fee_cents !== undefined && band.max_fee_cents !== undefined) return [band.min_fee_cents];
    return band.fee_cents === undefined ? [] : [band.fee_cents];
  });
  return minimums.length ? Math.min(...minimums) : null;
}

export function deliveryFees(distances: Record<string, number | null>): Record<string, number> | null {
  const entries = Object.entries(distances).map(([id, distance]) => [id, deliveryFeeCents(distance)] as const);
  if (entries.some(([, fee]) => fee === null)) return null;
  return Object.fromEntries(entries.map(([id, fee]) => [id, fee!]));
}
