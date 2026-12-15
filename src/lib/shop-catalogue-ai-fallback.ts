import type { CatalogueFieldSuggestion, CatalogueFieldValues } from "@/lib/shop-catalogue-enrichment";

export type CatalogueFallbackInput = {
  products: Array<CatalogueFieldValues & { index: number }>;
  departments: string[];
  categories: Array<{ department: string; name: string }>;
};

type ProviderName = "OpenRouter" | "Groq";
type Provider = {
  name: ProviderName;
  endpoint: string;
  model: string;
  apiKey: string;
};

const BATCH_SIZE = 25;

function nullableText(value: unknown, field: string): string | null {
  if (value === null || typeof value === "string") return value;
  throw new Error(`The fallback model returned an invalid ${field}.`);
}

function validateSuggestions(value: unknown, input: CatalogueFallbackInput, products: CatalogueFallbackInput["products"]): CatalogueFieldSuggestion[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("The fallback model returned invalid JSON.");
  }
  const rows = (value as Record<string, unknown>).suggestions;
  if (!Array.isArray(rows) || rows.length !== products.length) {
    throw new Error("The fallback model returned an incomplete set of suggestions.");
  }
  const productsByIndex = new Map(products.map((product) => [product.index, product]));
  const seen = new Set<number>();
  return rows.map((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new Error("The fallback model returned an invalid product suggestion.");
    }
    const row = entry as Record<string, unknown>;
    const product = typeof row.index === "number" ? productsByIndex.get(row.index) : undefined;
    if (!product || seen.has(product.index)) throw new Error("The fallback model returned a missing or duplicate product index.");
    seen.add(product.index);

    const brandSuggestion = nullableText(row.brand, "brand");
    const sizeSuggestion = nullableText(row.sizeLabel, "size");
    const departmentSuggestion = nullableText(row.department, "department");
    const categorySuggestion = nullableText(row.category, "category");
    const department = product.department ?? departmentSuggestion;
    const category = product.category ?? categorySuggestion;
    if (!product.department && department !== null && !input.departments.includes(department)) {
      throw new Error("The fallback model chose a department outside the active catalogue.");
    }
    if (!product.category && category !== null && !input.categories.some((candidate) => (
      candidate.name === category && candidate.department === department
    ))) {
      throw new Error("The fallback model chose a category outside the selected department.");
    }

    const brand = product.brand ?? brandSuggestion;
    const sizeLabel = product.sizeLabel ?? sizeSuggestion;
    if ((!product.brand && brand && brand.length > 100) || (!product.sizeLabel && sizeLabel && sizeLabel.length > 80)) {
      throw new Error("The fallback model returned a brand or size that is too long.");
    }
    return {
      index: product.index,
      brand: product.brand ?? brand,
      sizeLabel: product.sizeLabel ?? sizeLabel,
      department,
      category,
    };
  });
}

function promptFor(input: CatalogueFallbackInput, products: CatalogueFallbackInput["products"]): string {
  return [
    "Fill only missing product details for a grocery catalogue using each product name and any existing details.",
    "Return only a JSON object with one property named suggestions, containing one result per input product.",
    "Each result must have exactly these keys: index, brand, sizeLabel, department, category. Use null when a field cannot be determined.",
    "Copy all non-null existing fields exactly. Never overwrite them.",
    "Infer brand from the leading brand phrase when clear. Example: White Star Super Maize Meal 1kg has brand White Star Super and sizeLabel 1kg.",
    "Extract package quantity or size from the name (examples: 700g, 2L, 6 x 330ml); otherwise use null.",
    "For department choose an exact name from the supplied department list, or null if none fits.",
    "For category choose an exact category name from the supplied categories and only from the selected department; otherwise use null.",
    "Do not invent departments, categories, brands, sizes, or product facts.",
    `Departments: ${JSON.stringify(input.departments)}`,
    `Department/category pairs: ${JSON.stringify(input.categories)}`,
    `Products: ${JSON.stringify(products)}`,
  ].join("\n");
}

async function requestProvider(
  provider: Provider,
  prompt: string,
  fetcher: typeof fetch,
): Promise<unknown> {
  const response = await fetcher(provider.endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${provider.apiKey}`,
      "Content-Type": "application/json",
      ...(provider.name === "OpenRouter" ? { "X-Title": "Fetcha catalogue enrichment" } : {}),
    },
    body: JSON.stringify({
      model: provider.model,
      messages: [{ role: "user", content: prompt }],
      temperature: 0,
      max_tokens: 8_192,
      response_format: { type: "json_object" },
    }),
    signal: AbortSignal.timeout(30_000),
  });
  const result = await response.json() as {
    choices?: Array<{ message?: { content?: unknown } }>;
    error?: { message?: string };
  };
  if (!response.ok) {
    throw new Error(result.error?.message ?? `${provider.name} returned HTTP ${response.status}.`);
  }
  const content = result.choices?.[0]?.message?.content;
  if (typeof content !== "string") throw new Error(`${provider.name} returned no JSON content.`);
  try {
    return JSON.parse(content) as unknown;
  } catch {
    throw new Error(`${provider.name} returned malformed JSON.`);
  }
}

export async function suggestCatalogueFieldsWithFallback(
  input: CatalogueFallbackInput,
  apiKeys: { openRouter?: string; groq?: string },
  fetcher: typeof fetch = fetch,
): Promise<{ suggestions: CatalogueFieldSuggestion[]; provider: string }> {
  const providers: Provider[] = [
    apiKeys.openRouter ? {
      name: "OpenRouter",
      endpoint: "https://openrouter.ai/api/v1/chat/completions",
      model: "openai/gpt-6-luna",
      apiKey: apiKeys.openRouter,
    } : null,
    apiKeys.groq ? {
      name: "Groq",
      endpoint: "https://api.groq.com/openai/v1/chat/completions",
      model: "openai/gpt-oss-120b",
      apiKey: apiKeys.groq,
    } : null,
  ].filter((provider): provider is Provider => provider !== null);
  if (!providers.length) throw new Error("Set OPENROUTER_API_KEY or GROQ_API_KEY in the Vercel server environment.");

  const suggestions: CatalogueFieldSuggestion[] = [];
  const usedProviders = new Set<ProviderName>();
  for (let offset = 0; offset < input.products.length; offset += BATCH_SIZE) {
    const batch = input.products.slice(offset, offset + BATCH_SIZE);
    const failures: string[] = [];
    let batchSuggestions: CatalogueFieldSuggestion[] | undefined;
    for (const provider of providers) {
      try {
        const result = await requestProvider(provider, promptFor(input, batch), fetcher);
        batchSuggestions = validateSuggestions(result, input, batch);
        usedProviders.add(provider.name);
        break;
      } catch (error) {
        failures.push(`${provider.name}: ${error instanceof Error ? error.message : "request failed"}`);
      }
    }
    if (!batchSuggestions) {
      throw new Error(`All configured fallback providers failed. ${failures.join(" ")}`);
    }
    suggestions.push(...batchSuggestions);
  }

  return { suggestions, provider: [...usedProviders].join(" + ") };
}
