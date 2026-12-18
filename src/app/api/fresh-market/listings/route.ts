import { z } from "zod";
import { HttpError, toResponse } from "@/lib/errors";
import { haversineM } from "@/lib/geo";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Query = z.object({
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
});

const packingLabels: Record<string, string> = {
  loose: "loose",
  sack: "sack",
  plastic_bucket: "plastic bucket",
  black_plastic_bag: "black plastic bag",
  clear_plastic_bag: "clear plastic bag",
};

function amountLabel(listing: {
  listing_type: string;
  unit: string | null;
  weight_value: number | null;
  weight_unit: string | null;
  pieces: number | null;
  packing: string;
  packing_other_text: string | null;
  categoryName: string;
}) {
  if (listing.listing_type === "weight") return `${listing.weight_value} ${listing.weight_unit}`;
  if (listing.listing_type === "single") return listing.unit ?? "";
  const pack = listing.packing === "other"
    ? listing.packing_other_text ?? "pack"
    : packingLabels[listing.packing] ?? "pack";
  return `A ${pack} of ${listing.categoryName.toLowerCase()}, ${listing.pieces} inside`;
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const params = Query.parse({
      lat: url.searchParams.get("lat") ?? undefined,
      lng: url.searchParams.get("lng") ?? undefined,
    });
    if ((params.lat === undefined) !== (params.lng === undefined)) {
      throw new HttpError(400, "Provide both latitude and longitude.");
    }

    const admin = supabaseAdmin();
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { data, error } = await admin.from("local_market_listings")
      .select("id,category_id,listing_type,unit,weight_value,weight_unit,pieces,packing,packing_other_text,price_cents,stock_qty,photo_path,last_stock_update_at,seller_vendor_id,local_market_categories!inner(name,display_order,is_active),vendors!inner(status,is_store_active,accepts_delivery,accepts_collection)")
      .eq("status", "approved")
      .eq("is_available", true)
      .gt("stock_qty", 0)
      .gte("last_stock_update_at", cutoff)
      .eq("local_market_categories.is_active", true)
      .in("vendors.status", ["active", "proxy_approved"])
      .eq("vendors.is_store_active", true)
      .order("price_cents");
    if (error) throw error;

    let rows = data ?? [];
    const distanceByVendor = new Map<string, number>();
    if (params.lat !== undefined && params.lng !== undefined && rows.length) {
      const vendorIds = [...new Set(rows.map((row) => row.seller_vendor_id))];
      const { data: pins, error: pinError } = await admin.from("vendor_pin_v")
        .select("vendor_id,lat,lng").in("vendor_id", vendorIds);
      if (pinError) throw pinError;
      for (const pin of pins ?? []) {
        const distance = haversineM({ lat: params.lat, lng: params.lng }, { lat: pin.lat, lng: pin.lng });
        if (distance <= 10_000) distanceByVendor.set(pin.vendor_id, distance);
      }
      rows = rows.filter((row) => distanceByVendor.has(row.seller_vendor_id));
    }

    const listings = rows.map((row) => {
      const category = Array.isArray(row.local_market_categories)
        ? row.local_market_categories[0]
        : row.local_market_categories;
      if (!category) throw new Error(`Missing local market category for listing ${row.id}.`);
      const base = {
        id: row.id,
        categoryName: category.name,
        listingType: row.listing_type,
        unit: row.unit,
        weightValue: row.weight_value,
        weightUnit: row.weight_unit,
        pieces: row.pieces,
        packing: row.packing,
        packingOtherText: row.packing_other_text,
        priceCents: row.price_cents,
        stockQty: row.stock_qty,
        image: `/api/fresh-market/listings/${row.id}/image`,
        distanceMeters: distanceByVendor.get(row.seller_vendor_id) ?? null,
      };
      return {
        categoryOrder: category.display_order,
        distanceMeters: distanceByVendor.get(row.seller_vendor_id) ?? Number.POSITIVE_INFINITY,
        listing: {
          ...base,
          amountLabel: amountLabel({
            listing_type: row.listing_type,
            unit: row.unit,
            weight_value: row.weight_value,
            weight_unit: row.weight_unit,
            pieces: row.pieces,
            packing: row.packing,
            packing_other_text: row.packing_other_text,
            categoryName: category.name,
          }),
          packingLabel: row.packing === "loose" ? null
            : row.listing_type === "pieces" ? null
              : row.packing === "other" ? row.packing_other_text
                : `In a ${packingLabels[row.packing]}`,
          weightNote: row.listing_type === "weight" || (row.listing_type === "single" && row.unit === "per kg")
            ? "Weighed when packed. Final price on your receipt, within 10%."
            : null,
        },
      };
    }).sort((a, b) => a.distanceMeters - b.distanceMeters
      || a.categoryOrder - b.categoryOrder
      || a.listing.categoryName.localeCompare(b.listing.categoryName)
      || a.listing.priceCents - b.listing.priceCents)
      .map((item) => item.listing);

    return Response.json({ listings }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    return toResponse(error);
  }
}
