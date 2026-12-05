export function parsePrice(input: string): number | null {
  const match = input.trim().match(/^(?:R|r)?\s*(\d{1,5}(?:[.,]\d{1,2})?)$/);
  if (!match) return null;
  const cents = Math.round(Number(match[1].replace(",", ".")) * 100);
  return cents > 0 ? cents : null;
}

export function parseItemCaption(caption?: string): { name: string; priceCents: number } | null {
  if (!caption) return null;
  const match = caption.trim().match(/^(.*?)[\s\-–—:@=]*(?:R|r)?\s*(\d{1,5}(?:[.,]\d{1,2})?)\s*$/);
  if (!match || !match[1].trim()) return null;
  const priceCents = Math.round(Number(match[2].replace(",", ".")) * 100);
  return priceCents > 0 ? { name: match[1].trim().slice(0, 80), priceCents } : null;
}

export const HOURS_PRESETS = {
  weekdays: { label: "Mon–Fri 08:00–17:00", days: [1, 2, 3, 4, 5], open: "08:00", close: "17:00" },
  monsat: { label: "Mon–Sat 07:00–18:00", days: [1, 2, 3, 4, 5, 6], open: "07:00", close: "18:00" },
  daily: { label: "Every day 07:00–19:00", days: [0, 1, 2, 3, 4, 5, 6], open: "07:00", close: "19:00" },
  weekend: { label: "Sat–Sun 08:00–16:00", days: [6, 0], open: "08:00", close: "16:00" },
} as const;
