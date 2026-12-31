import { generateJson } from "../_shared/gemini.ts";
import { preflight, respond, serviceClient } from "../_shared/http.ts";

type ProductInput = {
  index: number;
  name: string;
  description?: string | null;
  brand: string | null;
  sizeLabel: string | null;
  department: string | null;
  category: string | null;
  subcategory: string | null;
  attributeFields: ProductAttributeField[];
};
type ProductAttributeField = { key: string; label: string; options?: string[] };
type CategoryInput = { department: string; name: string };
type SubcategoryInput = { department: string; category: string; name: string };
type Suggestion = Omit<ProductInput, "name" | "description" | "attributeFields"> & {
  attributes?: Record<string, string | null>;
};

class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

function nullableText(value: unknown, field: string, status = 400): string | null {
  if (value === null || typeof value === "string") return value;
  throw new HttpError(status, `The product ${field} value is invalid.`);
}

function validateInput(value: unknown): {
  products: ProductInput[];
  departments: string[];
  categories: CategoryInput[];
  subcategories: SubcategoryInput[];
} {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new HttpError(400, "The catalogue request is invalid.");
  const input = value as Record<string, unknown>;
  if (!Array.isArray(input.products) || input.products.length < 1 || input.products.length > 200
    || !Array.isArray(input.departments) || input.departments.length > 200
    || !Array.isArray(input.categories) || input.categories.length > 500
    || !Array.isArray(input.subcategories) || input.subcategories.length > 2_000) {
    throw new HttpError(400, "Choose between one and 200 products and provide the active catalogue hierarchy.");
  }
  if (input.departments.some((entry) => typeof entry !== "string")) {
    throw new HttpError(400, "The catalogue department list is invalid.");
  }
  const departments = input.departments as string[];
  const categories = input.categories.flatMap((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new HttpError(400, "The catalogue category list is invalid.");
    const row = entry as Record<string, unknown>;
    if (typeof row.department !== "string" || typeof row.name !== "string") {
      throw new HttpError(400, "The catalogue category list is invalid.");
    }
    return [{ department: row.department, name: row.name }];
  });
  const subcategories = input.subcategories.flatMap((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new HttpError(400, "The catalogue subcategory list is invalid.");
    const row = entry as Record<string, unknown>;
    if (typeof row.department !== "string" || typeof row.category !== "string" || typeof row.name !== "string") {
      throw new HttpError(400, "The catalogue subcategory list is invalid.");
    }
    return [{ department: row.department, category: row.category, name: row.name }];
  });
  const products = input.products.map((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new HttpError(400, "Each product must be an object.");
    const row = entry as Record<string, unknown>;
    if (typeof row.index !== "number" || !Number.isInteger(row.index)
      || typeof row.name !== "string" || row.name.trim().length < 1 || row.name.length > 160) {
      throw new HttpError(400, "Each product needs a valid index and name.");
    }
    const attributeFields = row.attributeFields === undefined ? [] : row.attributeFields;
    if (!Array.isArray(attributeFields) || attributeFields.length > 30) {
      throw new HttpError(400, "The product attribute field list is invalid.");
    }
    const validatedAttributeFields = attributeFields.map((entry) => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
        throw new HttpError(400, "The product attribute field list is invalid.");
      }
      const field = entry as Record<string, unknown>;
      if (typeof field.key !== "string" || !field.key.trim() || field.key.length > 50
        || typeof field.label !== "string" || !field.label.trim() || field.label.length > 80
        || (field.options !== undefined && (!Array.isArray(field.options) || field.options.length > 100
          || field.options.some((option) => typeof option !== "string" || option.length > 100)))) {
        throw new HttpError(400, "The product attribute field list is invalid.");
      }
      return {
        key: field.key.trim(),
        label: field.label.trim(),
        ...(field.options ? { options: field.options as string[] } : {}),
      };
    });
    if (new Set(validatedAttributeFields.map((field) => field.key)).size !== validatedAttributeFields.length) {
      throw new HttpError(400, "Product attribute field keys must be unique.");
    }
    return {
      index: row.index,
      name: row.name.trim(),
      ...(row.description === undefined ? {} : { description: nullableText(row.description, "description") }),
      brand: nullableText(row.brand, "brand"),
      sizeLabel: nullableText(row.sizeLabel, "size"),
      department: nullableText(row.department, "department"),
      category: nullableText(row.category, "category"),
      subcategory: nullableText(row.subcategory, "subcategory"),
      attributeFields: validatedAttributeFields,
    };
  });
  if (new Set(products.map((product) => product.index)).size !== products.length) {
    throw new HttpError(400, "Product indexes must be unique.");
  }
  return { products, departments, categories, subcategories };
}

function validateSuggestions(
  value: unknown,
  products: ProductInput[],
  departments: string[],
  categories: CategoryInput[],
  subcategories: SubcategoryInput[],
): Suggestion[] {
  if (!Array.isArray(value) || value.length !== products.length) throw new Error("Gemini did not return one result for every product.");
  const productsByIndex = new Map(products.map((product) => [product.index, product]));
  const seen = new Set<number>();
  return value.map((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new Error("Gemini returned an invalid product suggestion.");
    const row = entry as Record<string, unknown>;
    const product = typeof row.index === "number" ? productsByIndex.get(row.index) : undefined;
    if (!product || seen.has(product.index)) throw new Error("Gemini returned a missing or duplicate product index.");
    seen.add(product.index);
    const brandSuggestion = nullableText(row.brand, "brand", 500);
    const sizeSuggestion = nullableText(row.sizeLabel, "size", 500);
    const departmentSuggestion = nullableText(row.department, "department", 500);
    const categorySuggestion = nullableText(row.category, "category", 500);
    const subcategorySuggestion = nullableText(row.subcategory, "subcategory", 500);
    const attributeFields = product.attributeFields ?? [];
    const rawAttributes = row.attributes === undefined && attributeFields.length === 0 ? {} : row.attributes;
    if (!rawAttributes || typeof rawAttributes !== "object" || Array.isArray(rawAttributes)) {
      throw new Error("Gemini returned invalid product attributes.");
    }
    const returnedAttributes = rawAttributes as Record<string, unknown>;
    const expectedAttributeKeys = new Set(attributeFields.map((field) => field.key));
    if (Object.keys(returnedAttributes).some((key) => !expectedAttributeKeys.has(key))) {
      throw new Error("Gemini returned unexpected product attributes.");
    }
    const attributes: Record<string, string | null> = {};
    for (const field of attributeFields) {
      const attribute = nullableText(returnedAttributes[field.key], field.label, 500);
      if (attribute !== null && (attribute.length > 100 || (field.options && !field.options.includes(attribute)))) {
        throw new Error(`Gemini returned an invalid value for ${field.label}.`);
      }
      attributes[field.key] = attribute;
    }
    const department = product.department ?? departmentSuggestion;
    const category = product.category ?? categorySuggestion;
    const subcategory = product.subcategory ?? subcategorySuggestion;
    if (!product.department && department !== null && !departments.includes(department)) {
      throw new Error("Gemini chose a department outside the active catalogue.");
    }
    if (!product.category && category !== null && !categories.some((candidate) => (
      candidate.name === category && candidate.department === department
    ))) {
      throw new Error("Gemini chose a category outside the selected department.");
    }
    if (!product.subcategory && subcategory !== null && !subcategories.some((candidate) => (
      candidate.name === subcategory && candidate.department === department && candidate.category === category
    ))) {
      throw new Error("Gemini chose a subcategory outside the selected category.");
    }

    const brand = product.brand ?? brandSuggestion;
    const sizeLabel = product.sizeLabel ?? sizeSuggestion;
    if ((!product.brand && brand && brand.length > 100) || (!product.sizeLabel && sizeLabel && sizeLabel.length > 80)) {
      throw new Error("Gemini returned a brand or size that is too long.");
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

function compactHierarchy(input: {
  departments: string[];
  categories: CategoryInput[];
  subcategories: SubcategoryInput[];
}) {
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

Deno.serve(async (request) => {
  const preflightResponse = preflight(request);
  if (preflightResponse) return preflightResponse;
  if (request.method !== "POST") return respond({ error: "Method not allowed." }, 405);

  try {
    const authorization = request.headers.get("Authorization");
    if (!authorization?.startsWith("Bearer ")) return respond({ error: "Sign in as an administrator to use Gemini." }, 401);
    const admin = serviceClient();
    const { data: { user }, error: authError } = await admin.auth.getUser(authorization.slice(7));
    if (authError || !user) return respond({ error: "Your session has expired. Sign in again." }, 401);
    const { data: profile, error: profileError } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
    if (profileError) throw profileError;
    if (profile?.role !== "admin") return respond({ error: "Administrator access is required." }, 403);

    const input = validateInput(await request.json());
    const suggestions: Suggestion[] = [];
    for (let offset = 0; offset < input.products.length; offset += 25) {
      const batch = input.products.slice(offset, offset + 25);
      const prompt = [
        "Fill only missing product details for the shop catalogue using the product name and any existing details.",
        "Return a JSON array, one object per input, with exactly these keys: index, brand, sizeLabel, department, category, subcategory, attributes.",
        "Copy all non-null existing fields exactly. Never overwrite or guess a value that is already present.",
        "Infer brand from the leading brand phrase when clear. Example: White Star Super Maize Meal 1kg has brand White Star Super and sizeLabel 1kg. Extract package quantity or size from the name (examples: 700g, 2L, 6 x 330ml); otherwise return null.",
        "For department choose an exact name from the supplied department list, or null if none fits.",
        "Choose exact names only from the supplied hierarchy; return null when no suitable value exists.",
        "For each product, attributes must contain exactly the keys listed in its attributeFields. Use an exact listed option when options are provided. Only fill a value when clearly supported by the product name, description, or supplied details; return null if irrelevant, unclear, or not specified. Never guess dietary, packaging, sweetness, or other product facts.",
        "Do not invent departments, categories, brands, sizes, or product facts.",
        `Hierarchy as [department, [[category, [subcategories]]]]: ${JSON.stringify(compactHierarchy(input))}`,
        `Products: ${JSON.stringify(batch)}`,
      ].join("\n");
      const batchSuggestions = await generateJson(
        [{ text: prompt }],
        (value) => validateSuggestions(value, batch, input.departments, input.categories, input.subcategories),
      );
      suggestions.push(...batchSuggestions);
    }
    return respond({ suggestions });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gemini could not fill catalogue fields.";
    const status = error instanceof HttpError ? error.status : 500;
    return respond({ error: message }, status);
  }
});
