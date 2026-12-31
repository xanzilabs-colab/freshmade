import { supabaseBrowser } from "@/lib/supabase/browser";
import { isCatalogueValueMissing, type CatalogueFieldSuggestion, type CatalogueFieldValues } from "@/lib/shop-catalogue-enrichment";

type CatalogueCategoryOption = { department: string; name: string };
type CatalogueSubcategoryOption = { department: string; category: string; name: string };
type EdgeFunctionError = { message?: string; context?: unknown };
export type CatalogueSuggestionResult = { suggestions: CatalogueFieldSuggestion[]; provider: string };
const MAX_PRODUCTS_PER_REQUEST = 16;
const EDGE_REQUEST_TIMEOUT_MS = 15_000;
const FALLBACK_REQUEST_TIMEOUT_MS = 55_000;

async function invokeEdge(body: object) {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      supabaseBrowser().functions.invoke("shop-catalogue-enrich", { body }),
      new Promise<never>((_resolve, reject) => {
        timeout = setTimeout(() => reject(new Error("Gemini Edge Function timed out after 15 seconds.")), EDGE_REQUEST_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

function isNullableText(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function withoutTrailingPunctuation(value: string): string {
  return value.replace(/[.!?]+$/, "");
}

function parseSuggestions(
  value: unknown,
  expectedProducts: Array<CatalogueFieldValues & { index: number }>,
): CatalogueFieldSuggestion[] {
  if (!Array.isArray(value) || value.length !== expectedProducts.length) {
    throw new Error("Gemini returned an incomplete set of catalogue suggestions.");
  }
  const expectedProductsByIndex = new Map(expectedProducts.map((product) => [product.index, product]));
  const seen = new Set<number>();
  const suggestions = value.map((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new Error("Gemini returned an invalid catalogue suggestion.");
    }
    const row = entry as Record<string, unknown>;
    const product = typeof row.index === "number" ? expectedProductsByIndex.get(row.index) : undefined;
    const expectedAttributeFields = product?.attributeFields ?? [];
    const rawAttributes = row.attributes === undefined && expectedAttributeFields.length === 0 ? {} : row.attributes;
    if (!product || seen.has(product.index)
      || !isNullableText(row.brand) || !isNullableText(row.sizeLabel)
      || !isNullableText(row.department) || !isNullableText(row.category)
      || !isNullableText(row.subcategory)
      || !rawAttributes || typeof rawAttributes !== "object" || Array.isArray(rawAttributes)) {
      throw new Error("Gemini returned catalogue suggestions in an unexpected format.");
    }
    seen.add(product.index);
    const returnedAttributes = rawAttributes as Record<string, unknown>;
    const expectedAttributeKeys = new Set(expectedAttributeFields.map((field) => field.key));
    if (Object.keys(returnedAttributes).some((key) => !expectedAttributeKeys.has(key))
      || expectedAttributeFields.some((field) => !isNullableText(returnedAttributes[field.key]))) {
      throw new Error("Gemini returned catalogue attributes in an unexpected format.");
    }
    const attributes: Record<string, string | null> = {};
    for (const field of expectedAttributeFields) {
      const value = returnedAttributes[field.key] as string | null;
      if (value !== null && (value.length > 100 || (field.options && !field.options.includes(value)))) {
        throw new Error(`Gemini returned an invalid value for ${field.label}.`);
      }
      attributes[field.key] = value;
    }
    return {
      index: product.index,
      brand: row.brand,
      sizeLabel: row.sizeLabel,
      department: row.department,
      category: row.category,
      subcategory: row.subcategory,
      ...(expectedAttributeFields.length ? { attributes } : {}),
    };
  });
  return suggestions;
}

async function requestFallback(
  body: {
    products: Array<CatalogueFieldValues & { index: number }>;
    departments: string[];
    categories: CatalogueCategoryOption[];
    subcategories: CatalogueSubcategoryOption[];
  },
  edgeFailure?: string,
): Promise<{ suggestions: CatalogueFieldSuggestion[]; provider: string }> {
  let response: Response;
  try {
    response = await fetch("/api/admin/shop-catalogue-enrich", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(FALLBACK_REQUEST_TIMEOUT_MS),
    });
  } catch (fallbackError) {
    const message = fallbackError instanceof Error ? fallbackError.message : "The fallback request failed.";
    throw new Error(edgeFailure
      ? `Gemini failed: ${withoutTrailingPunctuation(edgeFailure)}. Fallback AI failed: ${withoutTrailingPunctuation(message)}.`
      : withoutTrailingPunctuation(message));
  }
  const result = await response.json() as { suggestions?: unknown; provider?: unknown; error?: string };
  if (!response.ok) {
    const fallbackFailure = result.error ?? `Fallback AI returned HTTP ${response.status}.`;
    throw new Error(edgeFailure
      ? `Gemini failed: ${withoutTrailingPunctuation(edgeFailure)}. Fallback AI failed: ${withoutTrailingPunctuation(fallbackFailure)}.`
      : withoutTrailingPunctuation(fallbackFailure));
  }
  if (typeof result.provider !== "string" || !result.provider) {
    throw new Error("The fallback AI response did not identify its provider.");
  }
  return { suggestions: parseSuggestions(result.suggestions, body.products), provider: result.provider };
}

export async function suggestCatalogueFields(
  products: CatalogueFieldValues[],
  departments: string[],
  categories: CatalogueCategoryOption[],
  subcategories: CatalogueSubcategoryOption[] = [],
): Promise<CatalogueSuggestionResult> {
  const requests = products.flatMap((product, index) => {
    const attributeFields = (product.attributeFields ?? []).filter((field) => (
      isCatalogueValueMissing(product.attributes?.[field.key])
    ));
    const hasMissingCoreField = isCatalogueValueMissing(product.brand) || isCatalogueValueMissing(product.sizeLabel)
      || isCatalogueValueMissing(product.department) || isCatalogueValueMissing(product.category)
      || (product.subcategory !== undefined && isCatalogueValueMissing(product.subcategory));
    if (!hasMissingCoreField && attributeFields.length === 0) return [];
    return [{
      index,
      name: product.name,
      description: product.description,
      brand: isCatalogueValueMissing(product.brand) ? null : product.brand,
      sizeLabel: isCatalogueValueMissing(product.sizeLabel) ? null : product.sizeLabel,
      department: isCatalogueValueMissing(product.department) ? null : product.department,
      category: isCatalogueValueMissing(product.category) ? null : product.category,
      subcategory: isCatalogueValueMissing(product.subcategory) ? null : product.subcategory,
      attributeFields,
    }];
  });
  if (!requests.length) return { suggestions: [], provider: "Gemini" };
  const allSuggestions: CatalogueFieldSuggestion[] = [];
  const providers = new Set<string>();

  for (let offset = 0; offset < requests.length; offset += MAX_PRODUCTS_PER_REQUEST) {
    const batch = requests.slice(offset, offset + MAX_PRODUCTS_PER_REQUEST);
    const body = { products: batch, departments, categories, subcategories };
    let fallbackFailure: unknown;
    try {
      const fallback = await requestFallback(body);
      allSuggestions.push(...fallback.suggestions);
      providers.add(fallback.provider);
      continue;
    } catch (reason) {
      fallbackFailure = reason;
    }
    let data: unknown;
    let edgeError: unknown;
    try {
      const result = await invokeEdge(body);
      data = result.data;
      edgeError = result.error;
    } catch (reason) {
      edgeError = reason;
    }
    if (edgeError) {
      const edgeFailure = edgeError as EdgeFunctionError;
      let detail = "";
      let status: number | null = null;
      if (edgeFailure.context instanceof Response) {
        status = edgeFailure.context.status;
        try {
          const errorBody = await edgeFailure.context.clone().json() as { error?: string };
          detail = errorBody.error ?? "";
        } catch { /* Use the SDK error when the response body is not JSON. */ }
      }
      const edgeFailureMessage = detail || edgeFailure.message
        || (status ? `Gemini Edge Function returned HTTP ${status}.` : "Gemini Edge Function request failed.");
      const fallbackFailureMessage = fallbackFailure instanceof Error ? fallbackFailure.message : "Protected server fallback failed.";
      throw new Error(`Fallback AI failed: ${fallbackFailureMessage}. Gemini Edge Function failed: ${edgeFailureMessage}`);
    }
    try {
      if (!data || typeof data !== "object" || Array.isArray(data)) {
        throw new Error("Gemini returned an invalid catalogue response.");
      }
      const result = data as Record<string, unknown>;
      allSuggestions.push(...parseSuggestions(result.suggestions, batch));
      providers.add("Gemini");
    } catch (error) {
      const edgeFailureMessage = error instanceof Error ? error.message : "Gemini returned an invalid catalogue response.";
      const fallbackFailureMessage = fallbackFailure instanceof Error ? fallbackFailure.message : "Protected server fallback failed.";
      throw new Error(`Fallback AI failed: ${fallbackFailureMessage}. Gemini Edge Function failed: ${edgeFailureMessage}`);
    }
  }

  return { suggestions: allSuggestions, provider: [...providers].join(" + ") };
}
