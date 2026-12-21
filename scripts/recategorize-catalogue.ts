import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import dotenv from "dotenv";
dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });
dotenv.config();
import { createClient } from "@supabase/supabase-js";

const args = new Set(process.argv.slice(2));
const dryRun = args.has("--dry-run");
const batchArg = process.argv.find((arg) => arg.startsWith("--batch="));
const batchSize = Math.max(1, Math.min(25, Number(batchArg?.split("=")[1] ?? 25)));
const sourceFile = process.argv.find((arg) => arg.startsWith("--source="))?.split("=")[1]
  ?? path.resolve(process.cwd(), "grocery_catalogue (2).json");
const limitArg = process.argv.find((arg) => arg.startsWith("--limit="));
const limit = limitArg ? Math.max(1, Number(limitArg.split("=")[1])) : null;

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseUrl || !serviceRoleKey) throw new Error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");

const geminiKey = process.env.GEMINI_API_KEY;
const openRouterKey = process.env.OPENROUTER_API_KEY;
const groqKey = process.env.GROQ_API_KEY;
if (!geminiKey && !openRouterKey && !groqKey) throw new Error("Set GEMINI_API_KEY, OPENROUTER_API_KEY, or GROQ_API_KEY.");

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const minimumModelRequestIntervalMs = 5_000;
let lastModelRequestAt = 0;
let modelRequestQueue: Promise<void> = Promise.resolve();

async function waitForModelRequestSlot() {
  let release!: () => void;
  const previous = modelRequestQueue;
  modelRequestQueue = new Promise<void>((resolve) => { release = resolve; });
  await previous;
  const waitMs = minimumModelRequestIntervalMs - (Date.now() - lastModelRequestAt);
  if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
  lastModelRequestAt = Date.now();
  release();
}

type HierarchyRow = {
  id: string;
  name: string;
  categories: {
    id: string;
    name: string;
    subcategories: { id: string; name: string }[];
  }[];
};

type ProductRow = {
  id: string;
  name: string;
  description: string | null;
  brand: string | null;
  size_label: string | null;
  external_id: string | null;
  category_id: string | null;
  department_id: string | null;
};

class AIProviderError extends Error {}

async function loadHierarchy(): Promise<HierarchyRow[]> {
  const [{ data: departments, error: departmentError }, { data: categories, error: categoryError }, { data: subcategories, error: subcategoryError }] =
    await Promise.all([
      supabase.from("shop_catalogue_departments").select("id,name").eq("is_active", true).order("sort_order").order("name"),
      supabase.from("shop_catalogue_categories").select("id,department_id,name").eq("is_active", true).order("sort_order").order("name"),
      supabase.from("shop_catalogue_subcategories").select("id,category_id,name").eq("is_active", true).order("sort_order").order("name"),
    ]);
  if (departmentError) throw departmentError;
  if (categoryError) throw categoryError;
  if (subcategoryError) throw subcategoryError;
  return (departments ?? []).map((department) => ({
    id: department.id,
    name: department.name,
    categories: (categories ?? [])
      .filter((category) => category.department_id === department.id)
      .map((category) => ({
        id: category.id,
        name: category.name,
        subcategories: (subcategories ?? [])
          .filter((subcategory) => subcategory.category_id === category.id)
          .map((subcategory) => ({ id: subcategory.id, name: subcategory.name })),
      })),
  }));
}

async function loadProducts(): Promise<ProductRow[]> {
  const rows: ProductRow[] = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase.from("shop_catalogue_products")
      .select("id,name,description,brand,size_label,external_id,category_id,department_id")
      .is("subcategory_id", null)
      .eq("is_active", true)
      .order("id")
      .range(offset, offset + pageSize - 1);
    if (error) throw error;
    rows.push(...((data ?? []) as ProductRow[]));
    if (!data || data.length < pageSize) break;
  }
  return rows;
}

async function requestModel(prompt: string): Promise<unknown> {
  const providers = [
    geminiKey ? {
      kind: "gemini" as const,
      endpoint: `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(geminiKey)}`,
      title: "Gemini",
    } : null,
    openRouterKey ? {
      kind: "openai" as const,
      endpoint: "https://openrouter.ai/api/v1/chat/completions",
      model: "openai/gpt-6-luna",
      apiKey: openRouterKey,
      title: "OpenRouter",
    } : null,
    groqKey ? {
      kind: "openai" as const,
      endpoint: "https://api.groq.com/openai/v1/chat/completions",
      model: "openai/gpt-oss-120b",
      apiKey: groqKey,
      title: "Groq",
    } : null,
  ].filter((provider): provider is NonNullable<typeof provider> => provider !== null);

  const providerErrors: string[] = [];
  for (const provider of providers) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        await waitForModelRequestSlot();
        const response = await fetch(provider.endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(provider.kind === "openai" ? {
              Authorization: `Bearer ${provider.apiKey}`,
              ...(provider.title === "OpenRouter" ? { "X-Title": "Fetcha catalogue re-categorisation" } : {}),
            } : {}),
          },
          body: JSON.stringify(provider.kind === "gemini"
            ? {
              generationConfig: { responseMimeType: "application/json", temperature: 0, maxOutputTokens: 4_096 },
              contents: [{ parts: [{ text: prompt }] }],
            }
            : {
              model: provider.model,
              messages: [{ role: "user", content: prompt }],
              temperature: 0,
              max_tokens: 4_096,
              response_format: { type: "json_object" },
            }),
          signal: AbortSignal.timeout(60_000),
        });
        const body = await response.json() as {
          choices?: Array<{ message?: { content?: string } }>;
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          error?: { message?: string; status?: string };
        };
        if (!response.ok) throw new Error(`${provider.title} returned HTTP ${response.status}: ${body.error?.message ?? "request failed"}`);
        const content = provider.kind === "gemini"
          ? body.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("")
          : body.choices?.[0]?.message?.content;
        if (!content) throw new Error(`${provider.title} returned no content.`);
        return JSON.parse(content) as unknown;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        providerErrors.push(message);
        const status = Number(message.match(/HTTP (\d{3})/)?.[1] ?? 0);
        if ((status >= 400 && status < 500 && status !== 429)
          || /\bRPD\b|requests per day|available credits|weight_exceeds_budget|RESOURCE_EXHAUSTED/i.test(message)) break;
        const retryMatch = message.match(/try again in ([0-9.]+)s/i);
        const delaySeconds = retryMatch ? Number(retryMatch[1]) : null;
        const delay = delaySeconds && Number.isFinite(delaySeconds)
          ? Math.min(Math.max(delaySeconds + 1, 15), 60) * 1000
          : 750 * (attempt + 1);
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  }
  throw new AIProviderError(providerErrors.join(" | ") || "All AI providers failed.");
}

type CatalogueAssignment = {
  product_id: string;
  department: HierarchyRow | null;
  category: HierarchyRow["categories"][number] | null;
  subcategory: HierarchyRow["categories"][number]["subcategories"][number] | null;
  confidence: number;
  reason: string;
};

function classifyPrompt(hierarchy: HierarchyRow[], products: ProductRow[]) {
  const taxonomy = hierarchy.map((department) => ({
    department: department.name,
    categories: department.categories.map((category) => ({
      category: category.name,
      subcategories: category.subcategories.map((subcategory) => subcategory.name),
    })),
  }));
  return [
    "Classify each South African shop catalogue product into the supplied hierarchy.",
    "Choose the most accurate department, category, and subcategory for each product.",
    "Use only names in the supplied hierarchy. Use null when the product does not clearly fit.",
    "A subcategory must belong to the selected category.",
    "Return only JSON:",
    '{"assignments":[{"product_index":0,"department_name":"exact name or null","category_name":"exact name or null","subcategory_name":"exact name or null","confidence":0-1,"reason":"short reason"}]}',
    `Hierarchy: ${JSON.stringify(taxonomy)}`,
    `Products: ${JSON.stringify(products.map((product, product_index) => ({
      product_index,
      name: product.name,
      description: product.description,
      brand: product.brand,
      size: product.size_label,
    })))}`,
  ].join("\n");
}

function normalizedCatalogueName(value: string) {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function levenshtein(left: string, right: string) {
  const a = left.split("");
  const b = right.split("");
  const rows = Array.from({ length: a.length + 1 }, () => Array<number>(b.length + 1).fill(0));
  for (let i = 0; i <= a.length; i += 1) rows[i][0] = i;
  for (let j = 0; j <= b.length; j += 1) rows[0][j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      rows[i][j] = Math.min(
        rows[i - 1][j] + 1,
        rows[i][j - 1] + 1,
        rows[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
  }
  return rows[a.length][b.length];
}

function nearestCatalogueName<T extends { name: string }>(name: string, candidates: T[]) {
  const normalized = normalizedCatalogueName(name);
  const exact = candidates.find((candidate) => normalizedCatalogueName(candidate.name) === normalized);
  if (exact) return exact;
  let nearest: T | null = null;
  let nearestDistance = Number.POSITIVE_INFINITY;
  let tied = false;
  for (const candidate of candidates) {
    const distance = levenshtein(normalized, normalizedCatalogueName(candidate.name));
    if (distance < nearestDistance) {
      nearest = candidate;
      nearestDistance = distance;
      tied = false;
    } else if (distance === nearestDistance) {
      tied = true;
    }
  }
  return nearestDistance <= 2 && !tied ? nearest : null;
}

function validateAssignments(value: unknown, hierarchy: HierarchyRow[], products: ProductRow[]) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid AI response.");
  const assignments = (value as { assignments?: unknown }).assignments;
  if (!Array.isArray(assignments)) throw new Error("AI response has no assignments array.");
  const seen = new Set<number>();
  const normalized = assignments.map((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new Error("Invalid assignment.");
    const row = entry as Record<string, unknown>;
    if (typeof row.product_index !== "number" || !Number.isInteger(row.product_index)
      || row.product_index < 0 || row.product_index >= products.length || seen.has(row.product_index)) {
      throw new Error("Invalid or duplicate product index.");
    }
    seen.add(row.product_index);
    const departmentName = row.department_name === null ? null : typeof row.department_name === "string" ? row.department_name : undefined;
    const categoryName = row.category_name === null ? null : typeof row.category_name === "string" ? row.category_name : undefined;
    const subcategoryName = row.subcategory_name === null ? null : typeof row.subcategory_name === "string" ? row.subcategory_name : undefined;
    if (departmentName === undefined || categoryName === undefined || subcategoryName === undefined) {
      throw new Error("AI assignment has invalid hierarchy names.");
    }
    const department = departmentName ? nearestCatalogueName(departmentName, hierarchy) : null;
    const category = department && categoryName
      ? nearestCatalogueName(categoryName, department.categories)
      : null;
    const subcategory = category && subcategoryName
      ? nearestCatalogueName(subcategoryName, category.subcategories)
      : null;
    if (typeof row.confidence !== "number" || row.confidence < 0 || row.confidence > 1) throw new Error("Invalid confidence.");
    if (typeof row.reason !== "string") throw new Error("Missing reason.");
    return {
      product_id: products[row.product_index].id,
      department,
      category,
      subcategory,
      confidence: row.confidence,
      reason: row.reason.slice(0, 500),
    } satisfies CatalogueAssignment;
  });
  if (normalized.length !== products.length) throw new Error(`AI returned ${normalized.length} assignments for ${products.length} products.`);
  return normalized;
}

async function confirmLiveRun() {
  if (dryRun) return true;
  if (process.env.CATALOGUE_ALLOW_LIVE === "1") return true;
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = await new Promise<string>((resolve) => rl.question("Type APPLY to write assignments: ", resolve));
  rl.close();
  return answer.trim() === "APPLY";
}

async function main() {
  const hierarchy = await loadHierarchy();
  const sourceName = fs.existsSync(sourceFile) ? path.basename(sourceFile) : "supplied catalogue JSON";
  const allProducts = await loadProducts();
  const products = limit ? allProducts.slice(0, limit) : allProducts;
  const batches = Math.ceil(products.length / batchSize);
  console.log(JSON.stringify({
    mode: dryRun ? "dry-run" : "live",
    source: sourceName,
    departments: hierarchy.length,
    categories: hierarchy.reduce((sum, department) => sum + department.categories.length, 0),
    subcategories: hierarchy.reduce((sum, department) => sum + department.categories.reduce((categorySum, category) => categorySum + category.subcategories.length, 0), 0),
    productsNeedingAssignment: products.length,
    batchSize,
    estimatedBatches: batches,
    estimatedCost: "Provider/model pricing varies; OpenRouter and Groq are reused and no provider spend is included in this estimate.",
  }, null, 2));
  if (!dryRun && !(await confirmLiveRun())) {
    console.log("Cancelled; no database writes.");
    return;
  }

  let autoAssigned = 0;
  let needsReview = 0;
  let failed = 0;
  let itemsProcessed = 0;
  let batchesCompleted = 0;
  let nextOffset = 0;
  let fatalError: unknown = null;

  async function processBatch(offset: number) {
    const batch = products.slice(offset, offset + batchSize);
    let assignments: CatalogueAssignment[] = [];
    try {
      const response = await requestModel(classifyPrompt(hierarchy, batch));
      assignments = validateAssignments(response, hierarchy, batch);
    } catch (error) {
      if (error instanceof AIProviderError) throw error;
      failed += batch.length;
      console.error(JSON.stringify({
        batch: `${offset + 1}-${Math.min(offset + batchSize, products.length)}`,
        failed: batch.length,
        error: error instanceof Error ? error.message : String(error),
      }));
      if (!dryRun) {
        const { error: reviewError } = await supabase.from("shop_catalogue_category_review").upsert(
          batch.map((product) => ({
            product_kind: "catalogue",
            product_id: product.id,
            catalogue_product_id: product.id,
            current_department_id: product.department_id,
            current_category_id: product.category_id,
            proposed_subcategory_id: null,
            confidence: null,
            reason: `AI categorisation failed: ${error instanceof Error ? error.message : String(error)}`.slice(0, 500),
            status: "needs_review",
          })),
          { onConflict: "product_kind,product_id" },
        );
        if (reviewError) throw reviewError;
      }
      itemsProcessed += batch.length;
      batchesCompleted += 1;
      return;
    }

    const automatic = assignments.filter((assignment) => (
      assignment.department && assignment.category && assignment.subcategory && assignment.confidence >= 0.8
    ));
    const reviews = assignments.filter((assignment) => !automatic.includes(assignment));
    const reviewRows = reviews.map((assignment) => {
      const product = batch.find((row) => row.id === assignment.product_id);
      if (!product) throw new Error(`AI assignment references an unknown product: ${assignment.product_id}`);
      return {
        product_kind: "catalogue",
        product_id: assignment.product_id,
        catalogue_product_id: assignment.product_id,
        current_department_id: assignment.department?.id ?? product.department_id,
        current_category_id: assignment.category?.id ?? product.category_id,
        proposed_subcategory_id: assignment.subcategory?.id ?? null,
        confidence: assignment.confidence,
        reason: assignment.reason,
        status: "needs_review",
      };
    });

    if (dryRun) {
      for (const assignment of reviews) {
        console.log(JSON.stringify({
          proposal: {
            product_id: assignment.product_id,
            department_name: assignment.department?.name ?? null,
            category_name: assignment.category?.name ?? null,
            subcategory_id: assignment.subcategory?.id ?? null,
            confidence: assignment.confidence,
            reason: assignment.reason,
          },
          mode: "review",
        }));
      }
    } else {
      const groups = new Map<string, CatalogueAssignment[]>();
      for (const assignment of automatic) {
        if (!assignment.department || !assignment.category || !assignment.subcategory) continue;
        const key = `${assignment.department.id}\u0000${assignment.category.id}\u0000${assignment.subcategory.id}`;
        const group = groups.get(key) ?? [];
        group.push(assignment);
        groups.set(key, group);
      }
      for (const group of groups.values()) {
        const first = group[0];
        if (!first.department || !first.category || !first.subcategory) continue;
        const ids = group.map((assignment) => assignment.product_id);
        const { error } = await supabase.from("shop_catalogue_products")
          .update({
            department_id: first.department.id,
            category_id: first.category.id,
            subcategory_id: first.subcategory.id,
          })
          .in("id", ids)
          .is("subcategory_id", null);
        if (error) throw error;
        const { error: vendorProductError } = await supabase.from("products")
          .update({ subcategory_id: first.subcategory.id })
          .in("catalogue_product_id", ids)
          .is("subcategory_id", null);
        if (vendorProductError) throw vendorProductError;
      }
      const automaticIds = automatic.map((assignment) => assignment.product_id);
      if (automaticIds.length) {
        const { error: appliedReviewError } = await supabase.from("shop_catalogue_category_review")
          .update({ status: "applied" })
          .eq("product_kind", "catalogue")
          .eq("status", "needs_review")
          .in("product_id", automaticIds);
        if (appliedReviewError) throw appliedReviewError;
      }
      if (reviewRows.length) {
        const { error: reviewError } = await supabase.from("shop_catalogue_category_review")
          .upsert(reviewRows, { onConflict: "product_kind,product_id" });
        if (reviewError) throw reviewError;
      }
    }
    autoAssigned += automatic.length;
    needsReview += reviews.length;
    itemsProcessed += batch.length;
    batchesCompleted += 1;
    if (batchesCompleted % 10 === 0 || itemsProcessed === products.length) {
      console.log(JSON.stringify({ batchesCompleted, batchesTotal: batches, itemsProcessed, total: products.length, autoAssigned, needsReview, failed }));
    }
  }

  async function worker() {
    while (fatalError === null) {
      const offset = nextOffset;
      nextOffset += batchSize;
      if (offset >= products.length) return;
      try {
        await processBatch(offset);
      } catch (error) {
        fatalError = error;
        return;
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(4, batches) }, () => worker()));
  if (fatalError !== null) throw fatalError;
  console.log(JSON.stringify({ mode: dryRun ? "dry-run" : "live", autoAssigned, needsReview, failed }, null, 2));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
