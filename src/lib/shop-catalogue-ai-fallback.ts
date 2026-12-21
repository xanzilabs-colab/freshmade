import type { CatalogueFieldSuggestion, CatalogueFieldValues } from "@/lib/shop-catalogue-enrichment";

export type CatalogueFallbackInput = {
  products: Array<CatalogueFieldValues & { index: number }>;
  departments: string[];
  categories: Array<{ department: string; name: string }>;
  subcategories: Array<{ department: string; category: string; name: string }>;
};

type ProviderName = "OpenRouter" | "Groq";
type Provider = {
  name: ProviderName;
  endpoint: string;
  model: string;
  apiKey: string;
};

const BATCH_SIZE = 25;
const RETRIES_PER_PROVIDER = 1;
const DEFAULT_RETRY_DELAY_MS = 1_000;
const MAX_RETRY_DELAY_MS = 30_000;

class ProviderRequestError extends Error {
  constructor(message: string, readonly retryDelayMs: number | null) {
    super(message);
  }
}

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
    const subcategorySuggestion = nullableText(row.subcategory, "subcategory");
    const department = product.department ?? departmentSuggestion;
    const category = product.category ?? categorySuggestion;
    const subcategory = product.subcategory ?? subcategorySuggestion;
    if (!product.department && department !== null && !input.departments.includes(department)) {
      throw new Error("The fallback model chose a department outside the active catalogue.");
    }
    if (!product.category && category !== null && !input.categories.some((candidate) => (
      candidate.name === category && candidate.department === department
    ))) {
      throw new Error("The fallback model chose a category outside the selected department.");
    }
    if (!product.subcategory && subcategory !== null && !input.subcategories.some((candidate) => (
      candidate.name === subcategory && candidate.department === department && candidate.category === category
    ))) {
      throw new Error("The fallback model chose a subcategory outside the selected category.");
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
      subcategory,
    };
  });
}

function promptFor(input: CatalogueFallbackInput, products: CatalogueFallbackInput["products"]): string {
  const categoriesByDepartment = new Map<string, string[]>();
  for (const category of input.categories) {
    const categories = categoriesByDepartment.get(category.department) ?? [];
    categories.push(category.name);
    categoriesByDepartment.set(category.department, categories);
  }
  const subcategoriesByHierarchy = input.subcategories.map(({ department, category, name }) => ({ department, category, name }));
  return [
    "Fill only missing product details for the shop catalogue using each product name and any existing details.",
    "Return only a JSON object with one property named suggestions, containing one result per input product.",
    "Each result must have exactly these keys: index, brand, sizeLabel, department, category, subcategory. Use null when a field cannot be determined.",
    "Copy all non-null existing fields exactly. Never overwrite them.",
    "Infer brand from the leading brand phrase when clear. Example: White Star Super Maize Meal 1kg has brand White Star Super and sizeLabel 1kg.",
    "Extract package quantity or size from the name (examples: 700g, 2L, 6 x 330ml); otherwise use null.",
    "For department choose an exact name from the supplied department list, or null if none fits.",
    "For category choose an exact category name from the supplied categories and only from the selected department; otherwise use null.",
    "For subcategory choose an exact supplied subcategory whose department and category match the selected department and category; otherwise use null.",
    "Do not invent departments, categories, brands, sizes, or product facts.",
    `Departments: ${JSON.stringify(input.departments)}`,
    `Categories grouped by department: ${JSON.stringify(Object.fromEntries(categoriesByDepartment))}`,
    `Subcategories with their exact department and category: ${JSON.stringify(subcategoriesByHierarchy)}`,
    `Products: ${JSON.stringify(products)}`,
  ].join("\n");
}

function retryDelayMs(response: Response, message: string): number | null {
  const retryAfter = response.headers.get("Retry-After");
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1000, MAX_RETRY_DELAY_MS);
    const retryAt = Date.parse(retryAfter);
    if (Number.isFinite(retryAt)) return Math.min(Math.max(retryAt - Date.now(), 0), MAX_RETRY_DELAY_MS);
  }

  const match = message.match(/(?:try again|retry) (?:in|after) ([\d.]+)\s*(ms|s|seconds?|m|minutes?)\b/i);
  if (match) {
    const amount = Number(match[1]);
    const unit = match[2].toLowerCase();
    const multiplier = unit === "ms" ? 1 : unit.startsWith("m") ? 60_000 : 1000;
    const delay = amount * multiplier;
    return delay <= MAX_RETRY_DELAY_MS ? delay : null;
  }
  if (response.status === 402 && /in-flight requests/i.test(message)) return 2_000;
  if ([408, 429, 500, 502, 503, 504].includes(response.status)) return DEFAULT_RETRY_DELAY_MS;
  return null;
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
      max_tokens: 2_048,
      response_format: { type: "json_object" },
    }),
    signal: AbortSignal.timeout(30_000),
  });
  const result = await response.json() as {
    choices?: Array<{ message?: { content?: unknown } }>;
    error?: { message?: string };
  };
  if (!response.ok) {
    const message = result.error?.message ?? `${provider.name} returned HTTP ${response.status}.`;
    throw new ProviderRequestError(message, retryDelayMs(response, message));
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
      for (let attempt = 0; attempt <= RETRIES_PER_PROVIDER; attempt += 1) {
        try {
          const result = await requestProvider(provider, promptFor(input, batch), fetcher);
          batchSuggestions = validateSuggestions(result, input, batch);
          usedProviders.add(provider.name);
          break;
        } catch (error) {
          const retryDelay = error instanceof ProviderRequestError ? error.retryDelayMs : null;
          if (retryDelay !== null && attempt < RETRIES_PER_PROVIDER) {
            await new Promise((resolve) => setTimeout(resolve, retryDelay));
            continue;
          }
          failures.push(`${provider.name}: ${error instanceof Error ? error.message : "request failed"}`);
          break;
        }
      }
      if (batchSuggestions) break;
    }
    if (!batchSuggestions) {
      throw new Error(`All configured fallback providers failed. ${failures.join(" ")}`);
    }
    suggestions.push(...batchSuggestions);
  }

  return { suggestions, provider: [...usedProviders].join(" + ") };
}
