export type CatalogueImportRow = {
  name: string;
  description: string | null;
  brand: string | null;
  sizeLabel: string | null;
  barcode: string | null;
  externalId: string | null;
  sourceUrl: string | null;
  imagePath: string | null;
  priceCents: number;
  department: string | null;
  category: string | null;
  subcategory: string | null;
};

export type ExistingCatalogueProduct = {
  name: string;
  brand: string | null;
  size_label: string | null;
  barcode: string | null;
  external_id: string | null;
};

type UnknownRecord = Record<string, unknown>;

const text = (value: unknown) => typeof value === "string" ? value.trim() : "";
const firstText = (record: UnknownRecord, keys: string[]) => {
  for (const key of keys) {
    const value = text(record[key]);
    if (value) return value;
  }
  return null;
};

function unwrap(value: unknown): Array<{ record: UnknownRecord; department?: string; category?: string }> {
  if (Array.isArray(value)) return value.map((record) => ({ record: record as UnknownRecord }));
  if (!value || typeof value !== "object") throw new Error("The JSON root must be an array or object.");
  const record = value as UnknownRecord;
  if (Array.isArray(record.departments)) {
    return record.departments.flatMap((departmentValue) => {
      if (!departmentValue || typeof departmentValue !== "object") return [];
      const department = departmentValue as UnknownRecord;
      const departmentName = firstText(department, ["name", "title", "department"]);
      const categories = Array.isArray(department.categories) ? department.categories : [];
      if (!categories.length && Array.isArray(department.products)) {
        return department.products.map((product) => ({ record: product as UnknownRecord, department: departmentName ?? undefined }));
      }
      return categories.flatMap((categoryValue) => {
        if (!categoryValue || typeof categoryValue !== "object") return [];
        const category = categoryValue as UnknownRecord;
        const categoryName = firstText(category, ["name", "title", "category"]);
        return Array.isArray(category.products)
          ? category.products.map((product) => ({
            record: product as UnknownRecord,
            department: departmentName ?? undefined,
            category: categoryName ?? undefined,
          }))
          : [];
      });
    });
  }
  for (const key of ["products", "items", "results", "catalogue", "data", "records"]) {
    const candidate = record[key];
    const inheritedDepartment = firstText(record, ["department", "department_name", "departmentName", "aisle"]);
    const inheritedCategory = firstText(record, ["menu_category", "menuCategory", "category", "category_name", "categoryName", "subcategory"]);
    if (Array.isArray(candidate)) return candidate.map((entry) => ({
      record: entry as UnknownRecord,
      department: inheritedDepartment ?? undefined,
      category: inheritedCategory ?? undefined,
    }));
    if (candidate && typeof candidate === "object") {
      const nested = candidate as UnknownRecord;
      for (const nestedKey of ["products", "items", "results", "records"]) {
        if (Array.isArray(nested[nestedKey])) return nested[nestedKey].map((entry) => ({
          record: entry as UnknownRecord,
          department: inheritedDepartment ?? firstText(nested, ["department", "department_name", "departmentName", "aisle"]) ?? undefined,
          category: inheritedCategory ?? firstText(nested, ["category", "category_name", "categoryName", "subcategory"]) ?? undefined,
        }));
      }
    }
  }
  if (Object.keys(record).some((key) => ["name", "title", "product_name", "productName"].includes(key))) return [{ record }];
  throw new Error("Could not find a product array. Use products, items, results, catalogue, data, or records.");
}

function nestedRecord(record: UnknownRecord, keys: string[]): UnknownRecord {
  for (const key of keys) {
    if (record[key] && typeof record[key] === "object" && !Array.isArray(record[key])) return record[key] as UnknownRecord;
  }
  return {};
}

function priceToCents(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    if (value <= 0) throw new Error("Price must be positive.");
    return value >= 1000 && Number.isInteger(value) ? Math.round(value) : Math.round(value * 100);
  }
  const raw = text(value);
  if (!raw) throw new Error("A price is required.");
  const hasCurrentPrice = /current\s+price\s+is/i.test(raw);
  const currentPrice = raw.match(/current\s+price\s+is\s*:?\s*(?:R|ZAR)?\s*([\d,]+(?:\.\d{1,2})?)/i);
  if (hasCurrentPrice && !currentPrice) throw new Error("A valid current price is required.");
  const centsField = raw.match(/(-?\d[\d,\s]*)(?:\s*cents?)$/i);
  if (centsField) return Math.round(Number(centsField[1].replace(/[,\s]/g, "")));
  const amount = currentPrice?.[1] ?? raw.replace(/[^\d.,-]/g, "").replace(/\s/g, "");
  if (!amount) throw new Error("A valid price is required.");
  const normalized = amount.includes(",") && !amount.includes(".")
    ? amount.replace(",", ".")
    : amount.replace(/,/g, "");
  const cents = Math.round(Number(normalized) * 100);
  if (!Number.isFinite(cents) || cents <= 0) throw new Error("A valid positive price is required.");
  return cents;
}

function normalizedKey(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function rowKeys(row: CatalogueImportRow): string[] {
  const keys: string[] = [];
  if (row.externalId) keys.push(`id:${normalizedKey(row.externalId)}`);
  if (row.barcode) keys.push(`barcode:${normalizedKey(row.barcode)}`);
  keys.push(`product:${normalizedKey([row.name, row.brand ?? "", row.sizeLabel ?? ""].join(" "))}`);
  return keys;
}

function existingProductKeys(product: ExistingCatalogueProduct): string[] {
  const keys: string[] = [];
  if (product.external_id) keys.push(`id:${normalizedKey(product.external_id)}`);
  if (product.barcode) keys.push(`barcode:${normalizedKey(product.barcode)}`);
  keys.push(`product:${normalizedKey([product.name, product.brand ?? "", product.size_label ?? ""].join(" "))}`);
  return keys;
}

export function filterExistingCatalogueRows(
  rows: CatalogueImportRow[],
  existingProducts: ExistingCatalogueProduct[],
) {
  const existingKeys = new Set(existingProducts.flatMap(existingProductKeys));
  const missingRows = rows.filter((row) => !rowKeys(row).some((key) => existingKeys.has(key)));
  return {
    rows: missingRows,
    skippedCount: rows.length - missingRows.length,
  };
}

function imagePathFromRecord(record: UnknownRecord): string | null {
  const explicit = firstText(record, [
    "image", "image_url", "imageUrl", "image_path", "imagePath",
    "photo", "photo_url", "photoUrl", "thumbnail", "thumbnail_url",
    "product_image", "productImage", "picture", "picture_url",
  ]);
  if (explicit) return explicit.slice(0, 1_000);
  const possibleUrl = firstText(record, ["url", "product_url", "productUrl", "source_url", "sourceUrl"]);
  if (possibleUrl && /\.(?:avif|gif|jpe?g|png|svg|webp)(?:[?#].*)?$/i.test(possibleUrl)) {
    return possibleUrl.slice(0, 1_000);
  }
  return null;
}

export function parseCatalogueJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch (initialError) {
    const repaired = text
      .replace(/}\s*,?\s*\band\b\s*(?=\{)/gi, "},")
      .replace(/]\s*,?\s*\band\b\s*(?=\[)/gi, "],");
    try {
      return JSON.parse(repaired) as unknown;
    } catch {
      throw initialError;
    }
  }
}

export function normalizeCatalogueImport(value: unknown): CatalogueImportRow[] {
  const entries = unwrap(value);
  if (entries.length > 5_000) throw new Error("Import at most 5,000 products at once.");
  const unique = new Map<string, CatalogueImportRow>();
  entries.forEach(({ record: entry, department: inheritedDepartment, category: inheritedCategory }, index) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new Error(`Product ${index + 1} must be an object.`);
    const record = entry as UnknownRecord;
    const departmentRecord = nestedRecord(record, ["department", "aisle", "section"]);
    const categoryRecord = nestedRecord(record, ["category", "subcategory", "classification"]);
    const name = firstText(record, ["name", "title", "product_name", "productName", "product"]);
    if (!name) throw new Error(`Product ${index + 1} is missing a name.`);
    const priceRaw = record.price_cents ?? record.priceCents ?? record.price ?? record.amount ?? record.cost;
    const externalId = firstText(record, ["external_id", "externalId", "id", "sku", "product_id", "productId", "code"]);
    const barcode = firstText(record, ["barcode", "ean", "upc", "gtin"]);
    const     department = firstText(record, ["department", "department_name", "departmentName", "aisle", "section"])
    ?? firstText(departmentRecord, ["name", "title"])
    ?? inheritedDepartment
    ?? null;
    const category = firstText(record, ["menu_category", "menuCategory", "category", "category_name", "categoryName", "subcategory", "classification"])
    ?? firstText(categoryRecord, ["name", "title"])
    ?? inheritedCategory
    ?? null;
    const row: CatalogueImportRow = {
      name: name.slice(0, 160),
      description: firstText(record, ["description", "details", "short_description", "shortDescription", "summary"])?.slice(0, 1_000) ?? null,
      brand: firstText(record, ["brand", "brand_name", "brandName", "manufacturer"])?.slice(0, 100) ?? null,
      sizeLabel: firstText(record, ["size", "size_label", "sizeLabel", "volume", "weight", "pack_size", "packSize"])?.slice(0, 80) ?? null,
      barcode: barcode?.slice(0, 80) ?? null,
      externalId: externalId?.slice(0, 120) ?? null,
      sourceUrl: firstText(record, ["source_url", "sourceUrl", "url", "product_url", "productUrl"])?.slice(0, 1_000) ?? null,
      imagePath: imagePathFromRecord(record),
      priceCents: priceToCents(priceRaw),
      department,
      category,
      subcategory: firstText(record, ["subcategory", "sub_category", "subCategory", "subcategory_name", "subcategoryName"])
        ?? null,
    };
    const dedupeKey = row.externalId
      ? `id:${normalizedKey(row.externalId)}`
      : row.barcode
        ? `barcode:${normalizedKey(row.barcode)}`
        : `product:${normalizedKey([row.name, row.brand ?? "", row.sizeLabel ?? ""].join(" "))}`;
    const existing = unique.get(dedupeKey);
    unique.set(dedupeKey, existing ? { ...existing, ...Object.fromEntries(Object.entries(row).filter(([, field]) => field !== null)) } : row);
  });
  return [...unique.values()];
}
