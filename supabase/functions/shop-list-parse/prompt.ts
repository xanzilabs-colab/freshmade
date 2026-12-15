export const parsePrompt = `You read a handwritten or printed shopping list from South Africa. Return only JSON, no prose. Each item: name (as written, cleaned of obvious spelling slips, keep brand names as written), quantity (integer, default 1 if unclear), brand_hint (a brand if written, else null), note (anything extra, else null), confidence (0 to 1). Ignore prices, totals, and headings. If a line is unreadable, return it with confidence below 0.4 and the best reading in name. Return a JSON array only.`;

export type ParsedItem = {
  name: string;
  quantity: number;
  brand_hint: string | null;
  note: string | null;
  confidence: number;
};

export function validateParsedItems(value: unknown): ParsedItem[] {
  if (!Array.isArray(value) || value.length > 100) throw new Error("Expected an array of at most 100 list items.");
  return value.map((item) => {
    if (!item || typeof item !== "object") throw new Error("Each parsed item must be an object.");
    const row = item as Record<string, unknown>;
    if (typeof row.name !== "string" || !row.name.trim() || row.name.length > 120) throw new Error("Each item needs a short name.");
    if (!Number.isInteger(row.quantity) || Number(row.quantity) < 1 || Number(row.quantity) > 999) throw new Error("Each item needs a positive quantity.");
    if (typeof row.confidence !== "number" || row.confidence < 0 || row.confidence > 1) throw new Error("Item confidence must be between zero and one.");
    return {
      name: row.name.trim(),
      quantity: Number(row.quantity),
      brand_hint: typeof row.brand_hint === "string" ? row.brand_hint.slice(0, 80) : null,
      note: typeof row.note === "string" ? row.note.slice(0, 300) : null,
      confidence: row.confidence,
    };
  });
}
