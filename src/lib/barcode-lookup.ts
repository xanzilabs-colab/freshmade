export type BarcodeLookupSource = "upcitemdb" | "open-products-facts";

export type BarcodeLookupProduct = {
  barcode: string;
  title: string;
  brand: string | null;
  description: string | null;
  imageUrl: string | null;
  source: BarcodeLookupSource;
};

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cleanText(value: unknown, maxLength: number) {
  if (typeof value !== "string") return null;
  const text = value.trim().replace(/\s+/g, " ");
  return text ? text.slice(0, maxLength) : null;
}

function cleanImageUrl(value: unknown) {
  const image = cleanText(value, 2048);
  if (!image) return null;
  try {
    const url = new URL(image);
    return url.protocol === "https:" && !url.username && !url.password ? url.toString() : null;
  } catch {
    return null;
  }
}

export function normalizeBarcode(value: string) {
  return value.trim().replace(/[\s-]/g, "");
}

export function isSupportedBarcode(value: string) {
  const barcode = normalizeBarcode(value);
  return /^\d{8}$|^\d{12}$|^\d{13}$|^\d{14}$/.test(barcode);
}

export function parseUpcItemDbResponse(payload: unknown, barcode: string): BarcodeLookupProduct | null {
  if (!isRecord(payload) || !Array.isArray(payload.items)) return null;
  const item = payload.items.find(isRecord);
  if (!item) return null;
  const title = cleanText(item.title, 200);
  if (!title) return null;
  const images = Array.isArray(item.images) ? item.images : [];
  return {
    barcode,
    title,
    brand: cleanText(item.brand, 100),
    description: cleanText(item.description, 1000),
    imageUrl: cleanImageUrl(images[0]),
    source: "upcitemdb",
  };
}

export function parseOpenProductsFactsResponse(payload: unknown, barcode: string): BarcodeLookupProduct | null {
  if (!isRecord(payload) || payload.status !== 1 || !isRecord(payload.product)) return null;
  const product = payload.product;
  const title = cleanText(product.product_name, 200) ?? cleanText(product.product_name_en, 200);
  if (!title) return null;
  return {
    barcode,
    title,
    brand: cleanText(product.brands, 100),
    description: cleanText(product.generic_name, 1000),
    imageUrl: cleanImageUrl(product.image_front_url),
    source: "open-products-facts",
  };
}
