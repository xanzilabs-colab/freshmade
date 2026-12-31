import type { CatalogueFieldSuggestion, CatalogueFieldValues } from "@/lib/shop-catalogue-enrichment";

export type CatalogueFallbackInput = {
  products: Array<CatalogueFieldValues & { index: number }>;
  departments: string[];
  categories: Array<{ department: string; name: string }>;
  subcategories: Array<{ department: string; category: string; name: string }>;
};

type ProviderName = "Gemini" | "OpenRouter" | "Groq";
type Provider = {
  name: ProviderName;
  endpoint: string;
  model: string;
  apiKey: string;
  kind: "gemini" | "openai";
};

const BATCH_SIZE = 16;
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
    const attributeFields = product.attributeFields ?? [];
    const rawAttributes = row.attributes === undefined && attributeFields.length === 0 ? {} : row.attributes;
    if (!rawAttributes || typeof rawAttributes !== "object" || Array.isArray(rawAttributes)) {
      throw new Error("The fallback model returned invalid product attributes.");
    }
    const returnedAttributes = rawAttributes as Record<string, unknown>;
    const expectedAttributeKeys = new Set(attributeFields.map((field) => field.key));
    if (Object.keys(returnedAttributes).some((key) => !expectedAttributeKeys.has(key))) {
      throw new Error("The fallback model returned unexpected product attributes.");
    }
    const attributes: Record<string, string | null> = {};
    for (const field of attributeFields) {
      const value = nullableText(returnedAttributes[field.key], field.label);
      if (value !== null && (value.length > 100 || (field.options && !field.options.includes(value)))) {
        throw new Error(`The fallback model returned an invalid value for ${field.label}.`);
      }
      attributes[field.key] = value;
    }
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
      ...(attributeFields.length ? { attributes } : {}),
    };
  });
}

function compactHierarchy(input: CatalogueFallbackInput) {
  return input.departments.map((department) => [
    department,
    input.categories
      .filter((category) => category.department === department)
      .map((category) => [
        category.name,
        input.subcategories
          .filter((subcategory) => subcategory.department === department && subcategory.category === category.name)
          .map((subcategory) => subcategory.name),
      ]),
  ]);
}

function promptFor(input: CatalogueFallbackInput, products: CatalogueFallbackInput["products"]): string {
  return [
    "Fill only missing product details for the shop catalogue using each product name and any existing details.",
    "Return only a JSON object with one property named suggestions, containing one result per input product.",
    "Each result must have exactly these keys: index, brand, sizeLabel, department, category, subcategory, attributes. Use null when a field cannot be determined.",
    "Copy all non-null existing fields exactly. Never overwrite them.",
    "Infer brand from the leading brand phrase when clear. Example: White Star Super Maize Meal 1kg has brand White Star Super and sizeLabel 1kg.",
    "Extract package quantity or size from the name (examples: 700g, 2L, 6 x 330ml); otherwise use null.",
    "For department choose an exact name from the supplied department list, or null if none fits.",
    "Choose exact names only from the supplied hierarchy; return null when no suitable value exists.",
    "For each product, attributes must contain exactly the keys listed in its attributeFields. Use an exact listed option when options are provided. Only fill a value when it is clearly supported by the product name, description, or supplied details; return null if it is irrelevant, unclear, or not specified. Never guess dietary, packaging, sweetness, or other product facts.",
    "Do not invent departments, categories, brands, sizes, or product facts.",
    `Hierarchy as [department, [[category, [subcategories]]]]: ${JSON.stringify(compactHierarchy(input))}`,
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
  const response = await fetcher(provider.endpoint, provider.kind === "gemini"
    ? {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        generationConfig: { responseMimeType: "application/json", temperature: 0 },
        contents: [{ parts: [{ text: prompt }] }],
      }),
      signal: AbortSignal.timeout(30_000),
    }
    : {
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
        max_tokens: 1_024,
        response_format: { type: "json_object" },
      }),
      signal: AbortSignal.timeout(30_000),
    });
  const result = await response.json() as {
    choices?: Array<{ message?: { content?: unknown } }>;
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    error?: { message?: string };
  };
  if (!response.ok) {
    const message = result.error?.message ?? `${provider.name} returned HTTP ${response.status}.`;
    throw new ProviderRequestError(message, retryDelayMs(response, message));
  }
  const content = provider.kind === "gemini"
    ? result.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("").trim()
    : result.choices?.[0]?.message?.content;
  if (typeof content !== "string") throw new Error(`${provider.name} returned no JSON content.`);
  try {
    return JSON.parse(content) as unknown;
  } catch {
    throw new Error(`${provider.name} returned malformed JSON.`);
  }
}

export async function suggestCatalogueFieldsWithFallback(
  input: CatalogueFallbackInput,
  apiKeys: { gemini?: string; openRouter?: string; groq?: string },
  fetcher: typeof fetch = fetch,
): Promise<{ suggestions: CatalogueFieldSuggestion[]; provider: string }> {
  const providers: Provider[] = [
    apiKeys.gemini ? {
      name: "Gemini",
      endpoint: `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(apiKeys.gemini)}`,
      model: "gemini-3.5-flash-lite",
      apiKey: apiKeys.gemini,
      kind: "gemini",
    } : null,
    apiKeys.openRouter ? {
      name: "OpenRouter",
      endpoint: "https://openrouter.ai/api/v1/chat/completions",
      model: "openai/gpt-6-luna",
      apiKey: apiKeys.openRouter,
      kind: "openai",
    } : null,
    apiKeys.groq ? {
      name: "Groq",
      endpoint: "https://api.groq.com/openai/v1/chat/completions",
      model: "openai/gpt-oss-120b",
      apiKey: apiKeys.groq,
      kind: "openai",
    } : null,
  ].filter((provider): provider is Provider => provider !== null);
  if (!providers.length) throw new Error("Set GEMINI_API_KEY, OPENROUTER_API_KEY, or GROQ_API_KEY in the Vercel server environment.");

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
