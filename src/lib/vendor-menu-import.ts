import { VendorOptionGroupsSchema, type VendorOptionGroupInput } from "@/lib/vendor-menu-options";

export type VendorMenuImportItem = {
  name: string;
  description: string;
  menuCategory: string;
  priceCents: number;
  isAvailable: boolean;
  readyNow: boolean;
  prepMinutes: number | null;
  availableForDelivery: boolean;
  availableForCollection: boolean;
  trackStock: boolean;
  stockCount: number | null;
  lowStockThreshold: number | null;
  optionGroups: VendorOptionGroupInput[];
};

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function textField(record: JsonRecord, keys: string[], label: string, maxLength: number, fallback = ""): string {
  const key = keys.find((candidate) => record[candidate] !== undefined);
  if (!key) return fallback;
  const value = record[key];
  if (value === null) return fallback;
  if (typeof value !== "string") throw new Error(`${label} must be text.`);
  const text = value.trim();
  if (text.length > maxLength) throw new Error(`${label} must be ${maxLength} characters or fewer.`);
  return text;
}

function booleanField(record: JsonRecord, key: string, fallback: boolean): boolean {
  if (record[key] === undefined) return fallback;
  if (typeof record[key] !== "boolean") throw new Error(`${key} must be true or false.`);
  return record[key];
}

function countField(record: JsonRecord, key: string, fallback: number | null): number | null {
  if (record[key] === undefined) return fallback;
  const value = record[key];
  if (value === null) return null;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0 || value > 10_000) {
    throw new Error(`${key} must be a whole number between 0 and 10,000.`);
  }
  if (key === "prepMinutes" && value === 0) throw new Error("prepMinutes must be between 1 and 240, or null.");
  if (key === "prepMinutes" && value > 240) throw new Error("prepMinutes must be between 1 and 240, or null.");
  return value;
}

function priceInCents(record: JsonRecord): number {
  const centsKey = ["priceCents", "price_cents"].find((key) => record[key] !== undefined);
  if (centsKey) {
    const cents = record[centsKey];
    if (typeof cents !== "number" || !Number.isSafeInteger(cents) || cents < 1 || cents > 1_000_000) {
      throw new Error("priceCents must be a whole number between 1 and 1,000,000.");
    }
    return cents;
  }

  const price = record.price;
  let amount: number;
  if (typeof price === "number") {
    amount = price;
  } else if (typeof price === "string") {
    const normalized = price.trim().replace(/^(?:R|ZAR)\s*/i, "");
    if (!/^\d+(?:[.,]\d{1,2})?$/.test(normalized)) throw new Error("price must be a Rand amount, such as 77.50 or R77.50.");
    amount = Number(normalized.replace(",", "."));
  } else {
    throw new Error("Provide price in Rand, or priceCents as a whole number.");
  }

  const cents = Math.round(amount * 100);
  if (!Number.isFinite(amount) || !Number.isSafeInteger(cents) || cents < 1 || cents > 1_000_000) {
    throw new Error("price must be greater than zero and no more than R10,000.");
  }
  return cents;
}

function importRows(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (!isRecord(value)) throw new Error("The JSON root must be an array or an object containing an items array.");
  const rows = value.items ?? value.products;
  if (!Array.isArray(rows)) throw new Error("The JSON object must contain an items or products array.");
  return rows;
}

export function parseVendorMenuJson(text: string): VendorMenuImportItem[] {
  let value: unknown;
  try {
    value = JSON.parse(text) as unknown;
  } catch {
    throw new Error("The selected file is not valid JSON.");
  }

  const rows = importRows(value);
  if (rows.length === 0) throw new Error("The JSON file does not contain any menu items.");
  if (rows.length > 500) throw new Error("Upload no more than 500 menu items at a time.");

  return rows.map((row, index) => {
    if (!isRecord(row)) throw new Error(`Item ${index + 1} must be a JSON object.`);
    const label = `Item ${index + 1}`;
    const imageKeys = ["image", "imageUrl", "image_url", "imagePath", "image_path", "photo", "photoUrl", "photo_url"];
    if (imageKeys.some((key) => row[key] !== undefined && row[key] !== null && row[key] !== "")) {
      throw new Error(`${label}: images are not imported from JSON. Add item photos after import.`);
    }

    const name = textField(row, ["name", "title"], `${label} name`, 80);
    if (name.length < 2) throw new Error(`${label} name must be at least 2 characters.`);
    const description = textField(row, ["description"], `${label} description`, 500);
    const menuCategory = textField(row, ["menuCategory", "menu_category", "category"], `${label} category`, 40, "Other") || "Other";
    const isAvailable = booleanField(row, "isAvailable", true);
    const readyNow = booleanField(row, "readyNow", false);
    const availableForDelivery = booleanField(row, "availableForDelivery", true);
    const availableForCollection = booleanField(row, "availableForCollection", true);
    if (!availableForDelivery && !availableForCollection) {
      throw new Error(`${label}: enable delivery, collection, or both.`);
    }

    const prepMinutes = countField(row, "prepMinutes", null);
    const trackStock = booleanField(row, "trackStock", false);
    const stockCount = countField(row, "stockCount", null);
    const lowStockThreshold = countField(row, "lowStockThreshold", null);
    if (trackStock && stockCount === null) throw new Error(`${label}: stockCount is required when trackStock is true.`);

    const parsedGroups = VendorOptionGroupsSchema.safeParse(row.optionGroups ?? []);
    if (!parsedGroups.success) {
      throw new Error(`${label}: ${parsedGroups.error.issues[0]?.message ?? "invalid optionGroups."}`);
    }

    return {
      name,
      description,
      menuCategory,
      priceCents: priceInCents(row),
      isAvailable,
      readyNow,
      prepMinutes,
      availableForDelivery,
      availableForCollection,
      trackStock,
      stockCount,
      lowStockThreshold,
      optionGroups: parsedGroups.data,
    };
  });
}
