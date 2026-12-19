export const MIN_REVIEWS_FOR_COUNT = 5;

type RatingValue = number | string | null | undefined;

export type RatingDisplay =
  | { tier: "new"; average: null; countLabel: null }
  | { tier: "few"; average: string; countLabel: null }
  | { tier: "established"; average: string; countLabel: string };

function finiteNumber(value: RatingValue): number | null {
  if (value === null || value === undefined || (typeof value === "string" && !value.trim())) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function formatReviewCount(count: number): string {
  if (count < 1_000) return String(count);
  if (count < 10_000) {
    const tenths = Math.floor(count / 100);
    const label = tenths % 10 === 0 ? `${tenths / 10}k` : `${Math.floor(tenths / 10)}.${tenths % 10}k`;
    return count % 1_000 === 0 ? label : `${label}+`;
  }
  const thousands = Math.floor(count / 1_000);
  return count % 1_000 === 0 ? `${thousands}k` : `${thousands}k+`;
}

export function getRatingDisplay({ average, count }: { average: RatingValue; count: RatingValue }): RatingDisplay {
  const numericAverage = finiteNumber(average);
  const numericCount = finiteNumber(count);
  const reviewCount = numericCount === null ? 0 : Math.floor(numericCount);
  if (numericAverage === null || reviewCount <= 0) {
    return { tier: "new", average: null, countLabel: null };
  }

  const clampedAverage = Math.max(0, Math.min(5, numericAverage));
  const roundedAverage = (Math.floor(clampedAverage * 10 + 0.5) / 10).toFixed(1);

  if (reviewCount < MIN_REVIEWS_FOR_COUNT) {
    return { tier: "few", average: roundedAverage, countLabel: null };
  }

  return { tier: "established", average: roundedAverage, countLabel: formatReviewCount(reviewCount) };
}
