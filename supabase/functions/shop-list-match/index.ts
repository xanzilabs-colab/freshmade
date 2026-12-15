import { generateJson } from "../_shared/gemini.ts";
import { preflight, requireCustomer, respond, statusForError } from "../_shared/http.ts";

type Input = { listId?: unknown; itemId?: unknown };
type MatchResult = { product_id: string | null; confidence: number };
type CatalogueProduct = { product_id: string; name: string; brand: string | null; size_label: string | null; price_cents: number; image_path: string | null; similarity: number };

function validateMatch(value: unknown): MatchResult {
  if (!value || typeof value !== "object") throw new Error("Expected a catalogue match object.");
  const result = value as Record<string, unknown>;
  if (result.product_id !== null && typeof result.product_id !== "string") throw new Error("Match product ID is invalid.");
  if (typeof result.confidence !== "number" || result.confidence < 0 || result.confidence > 1) throw new Error("Match confidence is invalid.");
  return { product_id: result.product_id as string | null, confidence: result.confidence };
}

Deno.serve(async (request) => {
  const preflightResponse = preflight(request);
  if (preflightResponse) return preflightResponse;
  if (request.method !== "POST") return respond({ error: "Method not allowed." }, 405);
  try {
    const input = await request.json() as Input;
    if (typeof input.listId !== "string" || typeof input.itemId !== "string") {
      return respond({ error: "A list item is required." }, 400);
    }
    const { admin } = await requireCustomer(request, input.listId, true);
    const { data: item, error: itemError } = await admin.from("shop_list_items")
      .select("id,list_id,name,brand_first,brand_second,match_method")
      .eq("id", input.itemId).eq("list_id", input.listId).maybeSingle();
    if (itemError) throw itemError;
    if (!item) return respond({ error: "List item not found." }, 404);
    if (item.match_method === "customer_rejected") return respond({ match: null, method: "customer_rejected", confidence: 0 });

    const query = [item.name, item.brand_first, item.brand_second].filter(Boolean).join(" ");
    const { data: candidates, error: searchError } = await admin.rpc("shop_catalogue_search", { p_query: query, p_limit: 5 });
    if (searchError) throw searchError;
    const ranked = (candidates ?? []) as CatalogueProduct[];
    const fuzzy = ranked.find((candidate) => candidate.similarity > 0.8);
    let selected: CatalogueProduct | undefined = fuzzy;
    let method = "fuzzy";
    let confidence = fuzzy?.similarity ?? 0;
    if (!selected && ranked.length) {
      method = "none";
      const prompt = `Select the best matching grocery catalogue product for the customer's item. Return JSON only: {"product_id": string|null, "confidence": number}. Choose null if none is suitable. The customer's name is authoritative; never invent a candidate. Item: ${JSON.stringify({ name: item.name, brand: item.brand_first ?? item.brand_second })}. Candidates: ${JSON.stringify(ranked.map(({ product_id, name, brand, size_label }) => ({ id: product_id, name, brand, size: size_label })))}`;
      const decision = await generateJson([{ text: prompt }], validateMatch);
      selected = decision.product_id ? ranked.find((candidate) => candidate.product_id === decision.product_id) : undefined;
      if (selected) {
        method = "gemini";
        confidence = decision.confidence;
      }
    }
    const { error: saveError } = await admin.from("shop_list_items").update({
      catalogue_product_id: selected?.product_id ?? null,
      match_method: selected ? method : "none",
      match_confidence: selected ? confidence : 0,
      image_path: selected?.image_path ?? null,
    }).eq("id", item.id).eq("list_id", input.listId);
    if (saveError) throw saveError;
    return respond({
      match: selected ? { id: selected.product_id, name: selected.name, brand: selected.brand, size: selected.size_label, imagePath: selected.image_path } : null,
      method: selected ? method : "none",
      confidence: selected ? confidence : 0,
    });
  } catch (error) {
    const status = statusForError(error);
    return respond({ error: error instanceof Error ? error.message : "Could not match this item." }, status);
  }
});
