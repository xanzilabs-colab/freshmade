import { supabaseBrowser } from "@/lib/supabase/browser";
import type { CatalogueFieldSuggestion, CatalogueFieldValues } from "@/lib/shop-catalogue-enrichment";

type CatalogueCategoryOption = { department: string; name: string };
type EdgeFunctionError = { message?: string; context?: unknown };

function isNullableText(value: unknown): value is string | null {
  return value === null || typeof value === "string";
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
): Promise<CatalogueFieldSuggestion[]> {
  const requests = products.flatMap((product, index) => (
    !product.brand?.trim() || !product.sizeLabel?.trim() || !product.department?.trim() || !product.category?.trim()
      ? [{ index, ...product }]
      : []
  ));
  if (!requests.length) return [];
  if (requests.length > 200) throw new Error("Ask Gemini to fill at most 200 products at a time. Split this file into smaller imports.");

  const { data, error } = await supabaseBrowser().functions.invoke("shop-catalogue-enrich", {
    body: { products: requests, departments, categories },
  });
  if (error) {
    const edgeError = error as EdgeFunctionError;
    let detail = "";
    if (edgeError.context instanceof Response) {
      try {
        const body = await edgeError.context.clone().json() as { error?: string };
        detail = body.error ?? "";
      } catch { /* Use the SDK error when the response body is not JSON. */ }
    }
    throw new Error(detail || edgeError.message || "Gemini could not fill catalogue fields.");
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("Gemini returned an invalid catalogue response.");
  }
  const result = data as Record<string, unknown>;
  return parseSuggestions(result.suggestions, new Set(requests.map((product) => product.index)));
}
