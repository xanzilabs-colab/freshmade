import { NextRequest } from "next/server";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { vendorCategorySlugs } from "@/lib/vendor-menu-access";
import {
  isSupportedBarcode,
  normalizeBarcode,
  parseOpenProductsFactsResponse,
  parseUpcItemDbResponse,
  type BarcodeLookupProduct,
} from "@/lib/barcode-lookup";

export const dynamic = "force-dynamic";
const lookupTimeoutMs = 8_000;

async function lookupSource(url: string) {
  const response = await fetch(url, {
    cache: "no-store",
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(lookupTimeoutMs),
  });
  if (!response.ok) throw new Error(`Barcode source returned HTTP ${response.status}.`);
  return await response.json() as unknown;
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
    if (!categorySlugs.includes("electronics-accessories")) {
      throw new HttpError(403, "Barcode lookup is available to Electronics & Accessories vendors.");
    }

    const barcode = normalizeBarcode(request.nextUrl.searchParams.get("barcode") ?? "");
    if (!isSupportedBarcode(barcode)) {
      throw new HttpError(400, "Enter a valid EAN or UPC barcode.");
    }

    const admin = supabaseAdmin();
    const { data: cached, error: cacheError } = await admin.from("barcode_cache")
      .select("barcode,title,brand,description,image_url,source")
      .eq("barcode", barcode)
      .maybeSingle();
    if (cacheError) throw cacheError;
    if (cached) {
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

    let upcUnavailable = false;
    try {
      const payload = await lookupSource(
        `https://api.upcitemdb.com/prod/trial/lookup?upc=${encodeURIComponent(barcode)}`,
      );
      const product = parseUpcItemDbResponse(payload, barcode);
      if (product) {
        await cacheProduct(product);
        return Response.json({ found: true, product }, { headers: { "Cache-Control": "private, no-store" } });
      }
    } catch (error) {
      upcUnavailable = true;
      console.warn("UPCitemdb barcode lookup failed; trying Open Products Facts.", error);
    }

    let factsUnavailable = false;
    try {
      const payload = await lookupSource(
        `https://world.openproductsfacts.org/api/v2/product/${encodeURIComponent(barcode)}.json`,
      );
      const product = parseOpenProductsFactsResponse(payload, barcode);
      if (product) {
        await cacheProduct(product);
        return Response.json({ found: true, product }, { headers: { "Cache-Control": "private, no-store" } });
      }
    } catch (error) {
      factsUnavailable = true;
      console.warn("Open Products Facts barcode lookup failed.", error);
    }

    if (upcUnavailable && factsUnavailable) {
      throw new HttpError(502, "Free barcode lookup services are temporarily unavailable. Enter product details manually.");
    }
    return Response.json({ found: false, barcode }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}
