import { NextRequest } from "next/server";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { vendorCategorySlugs } from "@/lib/vendor-menu-access";
import { canLookupProductBarcodes } from "@/lib/vendor-menu-policy";
import {
  barcodeProviderHasProduct,
  isSupportedBarcode,
  isValidBarcodeProviderResponse,
  normalizeBarcode,
  parseOpenFoodFactsResponse,
  parseOpenProductsFactsResponse,
  parseUpcItemDbResponse,
  type BarcodeLookupProduct,
} from "@/lib/barcode-lookup";

export const dynamic = "force-dynamic";
const lookupTimeoutMs = 8_000;

async function lookupSource(provider: string, url: string, barcode: string, decodedBarcode: string) {
  let response: Response;
  try {
    response = await fetch(url, {
      cache: "no-store",
      headers: {
        Accept: "application/json",
        "User-Agent": "FetchaVendorApp/1.0",
      },
      signal: AbortSignal.timeout(lookupTimeoutMs),
    });
  } catch (error) {
    console.warn("Barcode lookup provider response", {
      decodedBarcode,
      barcode,
      provider,
      status: null,
      response: error instanceof Error ? error.message : String(error),
    });
    throw error;
  }

  const rawResponse = await response.text();
  console.info("Barcode lookup provider response", {
    decodedBarcode,
    barcode,
    provider,
    status: response.status,
    response: rawResponse,
  });
  let payload: unknown;
  try {
    payload = JSON.parse(rawResponse) as unknown;
  } catch {
    throw new Error(`${provider} returned an invalid JSON response.`);
  }
  if (response.ok) return payload;

  const body = typeof payload === "object" && payload !== null && !Array.isArray(payload)
    ? payload as Record<string, unknown>
    : null;
  const result = typeof body?.result === "object" && body.result !== null && !Array.isArray(body.result)
    ? body.result as Record<string, unknown>
    : null;
  const expectedNotFound = response.status === 404 && (
    (provider === "open-products-facts" && body?.status === 0)
    || (provider === "open-food-facts" && body?.status === "failure" && result?.id === "product_not_found")
  );
  if (expectedNotFound) return payload;
  throw new Error(`${provider} returned HTTP ${response.status}.`);
}

async function cacheProduct(product: BarcodeLookupProduct) {
  const { error } = await supabaseAdmin().from("barcode_cache").upsert({
    barcode: product.barcode,
    title: product.title,
    brand: product.brand,
    description: product.description,
    image_url: product.imageUrl,
    source: product.source,
  }, { onConflict: "barcode" });
  if (error) throw error;
}

export async function GET(request: NextRequest) {
  try {
    const { vendor } = await requireVendor();
    const categorySlugs = await vendorCategorySlugs(supabaseAdmin(), vendor.id, vendor.category_id);
    if (!canLookupProductBarcodes(categorySlugs)) {
      throw new HttpError(403, "Barcode lookup is available to Electronics & Accessories and food vendors.");
    }

    const decodedBarcode = request.nextUrl.searchParams.get("barcode") ?? "";
    const barcode = normalizeBarcode(decodedBarcode);
    if (!isSupportedBarcode(barcode)) {
      console.warn("Barcode lookup rejected invalid decoded barcode", {
        decodedBarcode,
        status: 400,
        response: "Unsupported barcode format.",
      });
      throw new HttpError(400, "Enter a valid EAN or UPC barcode.");
    }

    const admin = supabaseAdmin();
    const { data: cached, error: cacheError } = await admin.from("barcode_cache")
      .select("barcode,title,brand,description,image_url,source")
      .eq("barcode", barcode)
      .maybeSingle();
    if (cacheError) throw cacheError;
    if (cached) {
      console.info("Barcode lookup cache response", {
        decodedBarcode,
        barcode,
        provider: cached.source,
        status: 200,
        response: JSON.stringify({ found: true, product: cached }),
      });
      return Response.json({
        found: true,
        product: {
          barcode: cached.barcode,
          title: cached.title,
          brand: cached.brand,
          description: cached.description,
          imageUrl: cached.image_url,
          source: cached.source,
        },
      }, { headers: { "Cache-Control": "private, no-store" } });
    }

    const providers = [
      {
        name: "upcitemdb",
        url: `https://api.upcitemdb.com/prod/trial/lookup?upc=${encodeURIComponent(barcode)}`,
        parse: parseUpcItemDbResponse,
      },
      {
        name: "open-products-facts",
        url: `https://world.openproductsfacts.org/api/v2/product/${encodeURIComponent(barcode)}.json`,
        parse: parseOpenProductsFactsResponse,
      },
      {
        name: "open-food-facts",
        url: `https://world.openfoodfacts.org/api/v3/product/${encodeURIComponent(barcode)}?fields=code,product_name,product_name_en,brands,generic_name`,
        parse: parseOpenFoodFactsResponse,
      },
    ] as const;
    const providerFailures: string[] = [];
    for (const provider of providers) {
      let product: BarcodeLookupProduct | null;
      try {
        const payload = await lookupSource(provider.name, provider.url, barcode, decodedBarcode);
        if (!isValidBarcodeProviderResponse(provider.name, payload, barcode)) {
          throw new Error(`${provider.name} returned an invalid or mismatched product response.`);
        }
        product = provider.parse(payload, barcode);
        if (!product && barcodeProviderHasProduct(provider.name, payload)) {
          throw new Error(`${provider.name} matched this barcode but returned no usable product name.`);
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        providerFailures.push(`${provider.name}: ${message}`);
        console.warn("Barcode lookup provider failed; continuing with remaining providers.", {
          decodedBarcode,
          barcode,
          provider: provider.name,
          error: message,
        });
        continue;
      }
      if (!product) continue;
      await cacheProduct(product);
      return Response.json({ found: true, product }, { headers: { "Cache-Control": "private, no-store" } });
    }

    if (providerFailures.length) {
      return Response.json({
        error: `Barcode lookup could not be completed for ${barcode}. ${providerFailures.join(" ")}`,
        barcode,
      }, { status: 502, headers: { "Cache-Control": "private, no-store" } });
    }
    return Response.json({ found: false, barcode }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}
