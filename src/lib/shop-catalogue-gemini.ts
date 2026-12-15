import { supabaseBrowser } from "@/lib/supabase/browser";
import type { CatalogueFieldSuggestion, CatalogueFieldValues } from "@/lib/shop-catalogue-enrichment";

type CatalogueCategoryOption = { department: string; name: string };
type EdgeFunctionError = { message?: string; context?: unknown };
export type CatalogueSuggestionResult = { suggestions: CatalogueFieldSuggestion[]; provider: string };
const MAX_PRODUCTS_PER_REQUEST = 200;

function isNullableText(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function withoutTrailingPunctuation(value: string): string {
  return value.replace(/[.!?]+$/, "");
}

function parseSuggestions(value: unknown, expectedIndexes: Set<number>): CatalogueFieldSuggestion[] {
  if (!Array.isArray(value) || value.length !== expectedIndexes.size) {
    throw new Error("Gemini returned an incomplete set of catalogue suggestions.");
  }
  const seen = new Set<number>();
  const suggestions = value.map((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new Error("Gemini returned an invalid catalogue suggestion.");
    }
    const row = entry as Record<string, unknown>;
    if (typeof row.index !== "number" || !expectedIndexes.has(row.index) || seen.has(row.index)
      || !isNullableText(row.brand) || !isNullableText(row.sizeLabel)
      || !isNullableText(row.department) || !isNullableText(row.category)) {
      throw new Error("Gemini returned catalogue suggestions in an unexpected format.");
    }
    seen.add(row.index);
    return {
      index: row.index,
      brand: row.brand,
      sizeLabel: row.sizeLabel,
      department: row.department,
      category: row.category,
    };
  });
  return suggestions;
}

export async function suggestCatalogueFields(
  products: CatalogueFieldValues[],
  departments: string[],
  categories: CatalogueCategoryOption[],
): Promise<CatalogueSuggestionResult> {
  const requests = products.flatMap((product, index) => (
    !product.brand?.trim() || !product.sizeLabel?.trim() || !product.department?.trim() || !product.category?.trim()
      ? [{ index, ...product }]
      : []
  ));
  if (!requests.length) return { suggestions: [], provider: "Gemini" };
  const allSuggestions: CatalogueFieldSuggestion[] = [];
  const providers = new Set<string>();

  for (let offset = 0; offset < requests.length; offset += MAX_PRODUCTS_PER_REQUEST) {
    const batch = requests.slice(offset, offset + MAX_PRODUCTS_PER_REQUEST);
    const body = { products: batch, departments, categories };
    const expectedIndexes = new Set(batch.map((product) => product.index));
    const { data, error } = await supabaseBrowser().functions.invoke("shop-catalogue-enrich", { body });
    if (error) {
      const edgeError = error as EdgeFunctionError;
      let detail = "";
      let status: number | null = null;
      if (edgeError.context instanceof Response) {
        status = edgeError.context.status;
        try {
          const errorBody = await edgeError.context.clone().json() as { error?: string };
          detail = errorBody.error ?? "";
        } catch { /* Use the SDK error when the response body is not JSON. */ }
      }
      const edgeFailure = detail || edgeError.message
        || (status ? `Gemini Edge Function returned HTTP ${status}.` : "Gemini Edge Function request failed.");
      let fallbackResponse: Response;
      try {
        fallbackResponse = await fetch("/api/admin/shop-catalogue-enrich", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
      } catch (fallbackError) {
        const message = fallbackError instanceof Error ? fallbackError.message : "The fallback request failed.";
        throw new Error(`Gemini failed: ${withoutTrailingPunctuation(edgeFailure)}. Fallback AI failed: ${withoutTrailingPunctuation(message)}.`);
      }
      const fallbackData = await fallbackResponse.json() as { suggestions?: unknown; provider?: unknown; error?: string };
      if (!fallbackResponse.ok) {
        const fallbackFailure = fallbackData.error ?? `Fallback AI returned HTTP ${fallbackResponse.status}.`;
        throw new Error(`Gemini failed: ${withoutTrailingPunctuation(edgeFailure)}. Fallback AI failed: ${withoutTrailingPunctuation(fallbackFailure)}.`);
      }
      if (typeof fallbackData.provider !== "string" || !fallbackData.provider) {
        throw new Error("The fallback AI response did not identify its provider.");
      }
      allSuggestions.push(...parseSuggestions(fallbackData.suggestions, expectedIndexes));
      providers.add(fallbackData.provider);
      continue;
    }
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      throw new Error("Gemini returned an invalid catalogue response.");
    }
    const result = data as Record<string, unknown>;
    allSuggestions.push(...parseSuggestions(result.suggestions, expectedIndexes));
    providers.add("Gemini");
  }

  return { suggestions: allSuggestions, provider: [...providers].join(" + ") };
}
