export type BarcodeLookupSource =
  | "own-catalogue"
  | "upcitemdb"
  | "open-products-facts"
  | "open-food-facts"
  | "open-beauty-facts"
  | "open-pet-food-facts";

export type BarcodeLookupProduct = {
  barcode: string;
  title: string;
  brand: string | null;
  description: string | null;
  imageUrl: string | null;
  category: string | null;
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

function barcodeMatches(candidate: unknown, barcode: string) {
  if (typeof candidate !== "string") return false;
  const value = normalizeBarcode(candidate);
  return value === barcode
    || (barcode.length === 12 && value === `0${barcode}`)
    || (value.length === 12 && barcode === `0${value}`);
}

export function isValidBarcodeProviderResponse(source: BarcodeLookupSource, payload: unknown, barcode: string) {
  if (!isRecord(payload)) return false;
  if (source === "upcitemdb") {
    if (!Array.isArray(payload.items) || (payload.code !== undefined && payload.code !== "OK")) return false;
    const items = payload.items.filter(isRecord);
    const hasMatchingItem = items.some((item) =>
      barcodeMatches(item.upc, barcode) || barcodeMatches(item.ean, barcode));
    return payload.items.length === 0 || (items.length === payload.items.length && hasMatchingItem);
  }
  if (source === "open-products-facts") {
    return payload.status === 0
      || (payload.status === "success" && isRecord(payload.product) && barcodeMatches(payload.product.code, barcode))
      || (payload.status === "failure" && isRecord(payload.result)
        && ["product_not_found", "product_found_with_a_different_product_type"].includes(String(payload.result.id)))
      || (payload.status === 1 && isRecord(payload.product) && barcodeMatches(payload.product.code, barcode));
  }
  if (source === "open-beauty-facts" || source === "open-pet-food-facts") {
    return (payload.status === "success" && isRecord(payload.product)
      && barcodeMatches(payload.product.code, barcode))
      || (payload.status === "failure" && isRecord(payload.result)
        && ["product_not_found", "product_found_with_a_different_product_type"].includes(String(payload.result.id)));
  }
  return (payload.status === "success" && isRecord(payload.product)
      && barcodeMatches(payload.product.code, barcode))
    || (payload.status === "failure" && isRecord(payload.result)
      && ["product_not_found", "product_found_with_a_different_product_type"].includes(String(payload.result.id)));
}

export function barcodeProviderHasProduct(source: BarcodeLookupSource, payload: unknown) {
  if (!isRecord(payload)) return false;
  if (source === "upcitemdb") return Array.isArray(payload.items) && payload.items.some(isRecord);
  return source === "open-products-facts"
    ? payload.status === 1 || payload.status === "success"
    : payload.status === "success";
}

export function parseUpcItemDbResponse(payload: unknown, barcode: string): BarcodeLookupProduct | null {
  if (!isRecord(payload) || !Array.isArray(payload.items)) return null;
  const item = payload.items.filter(isRecord).find((value) =>
    barcodeMatches(value.upc, barcode) || barcodeMatches(value.ean, barcode));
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
    category: cleanText(item.category, 200),
    source: "upcitemdb",
  };
}

export function parseOpenProductsFactsResponse(payload: unknown, barcode: string): BarcodeLookupProduct | null {
  if (!isRecord(payload) || (payload.status !== 1 && payload.status !== "success") || !isRecord(payload.product)) return null;
  const product = payload.product;
  if (!barcodeMatches(product.code, barcode)) return null;
  const title = cleanText(product.product_name, 200) ?? cleanText(product.product_name_en, 200);
  if (!title) return null;
  return {
    barcode,
    title,
    brand: cleanText(product.brands, 100),
    description: cleanText(product.generic_name, 1000),
    imageUrl: cleanImageUrl(product.image_front_url),
    category: cleanText(product.categories, 200),
    source: "open-products-facts",
  };
}

export function parseOpenFoodFactsResponse(payload: unknown, barcode: string): BarcodeLookupProduct | null {
  if (!isRecord(payload) || payload.status !== "success" || !isRecord(payload.product)) return null;
  const product = payload.product;
  if (!barcodeMatches(product.code, barcode)) return null;
  const title = cleanText(product.product_name, 200) ?? cleanText(product.product_name_en, 200);
  if (!title) return null;
  return {
    barcode,
    title,
    brand: cleanText(product.brands, 100),
    description: cleanText(product.generic_name, 1000),
    imageUrl: cleanImageUrl(product.image_front_url),
    category: cleanText(product.categories, 200),
    source: "open-food-facts",
  };
}

export function parseOpenFactsSisterResponse(
  payload: unknown,
  barcode: string,
  source: "open-beauty-facts" | "open-pet-food-facts",
): BarcodeLookupProduct | null {
  if (!isRecord(payload) || payload.status !== "success" || !isRecord(payload.product)) return null;
  const product = payload.product;
  if (!barcodeMatches(product.code, barcode)) return null;
  const title = cleanText(product.product_name, 200) ?? cleanText(product.product_name_en, 200);
  if (!title) return null;
  return {
    barcode,
    title,
    brand: cleanText(product.brands, 100),
    description: cleanText(product.generic_name, 1000),
    imageUrl: cleanImageUrl(product.image_front_url),
    category: cleanText(product.categories, 200),
    source,
  };
}

export function barcodeLookupSourceLabel(source: BarcodeLookupSource) {
  switch (source) {
    case "own-catalogue": return "Fetcha catalogue";
    case "upcitemdb": return "UPCitemdb";
    case "open-products-facts": return "Open Products Facts";
    case "open-food-facts": return "Open Food Facts";
    case "open-beauty-facts": return "Open Beauty Facts";
    case "open-pet-food-facts": return "Open Pet Food Facts";
  }
}
