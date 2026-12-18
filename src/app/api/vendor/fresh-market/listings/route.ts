import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { catalogImageUrl } from "@/lib/catalog-images";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { vendorCategorySlugs } from "@/lib/vendor-menu-access";

export const runtime = "nodejs";
export const maxDuration = 30;

const ListingInput = z.object({
  id: z.string().uuid().optional(),
  categoryId: z.string().uuid(),
  listingType: z.enum(["single", "weight", "pieces"]),
  unit: z.enum(["each", "per kg"]).nullable(),
  weightValue: z.number().positive().max(100_000).nullable(),
  weightUnit: z.enum(["g", "kg"]).nullable(),
  pieces: z.number().int().positive().max(100_000).nullable(),
  packing: z.enum(["loose", "sack", "plastic_bucket", "black_plastic_bag", "clear_plastic_bag", "other"]),
  packingOtherText: z.string().trim().max(60).nullable(),
  priceCents: z.number().int().min(1).max(10_000_000),
  stockQty: z.number().min(0).max(10_000),
});

function amountLabel(listing: {
  listing_type: string;
  unit: string | null;
  weight_value: number | null;
  weight_unit: string | null;
  pieces: number | null;
  packing: string;
  packing_other_text: string | null;
  local_market_categories: { name: string } | { name: string }[];
}) {
  const category = Array.isArray(listing.local_market_categories)
    ? listing.local_market_categories[0]
    : listing.local_market_categories;
  if (!category) throw new Error("Missing produce category for vendor listing.");
  if (listing.listing_type === "weight") return `${listing.weight_value} ${listing.weight_unit}`;
  if (listing.listing_type === "single") return listing.unit;
  const packing = listing.packing === "other"
    ? listing.packing_other_text
    : listing.packing === "plastic_bucket" ? "plastic bucket"
      : listing.packing === "black_plastic_bag" ? "black plastic bag"
        : listing.packing === "clear_plastic_bag" ? "clear plastic bag" : listing.packing;
  return listing.packing === "loose"
    ? `${listing.pieces} ${category.name.toLowerCase()}`
    : `A ${packing} of ${category.name.toLowerCase()}, ${listing.pieces} inside`;
}

async function assertMarketSeller(vendor: {
  id: string;
  category_id: string | null;
  department: string | null;
}, categoryId?: string) {
  const admin = supabaseAdmin();
  const slugs = await vendorCategorySlugs(admin, vendor.id, vendor.category_id);
  if (!slugs.includes("local-markets") && vendor.department !== "gardens_local_market") {
    throw new HttpError(403, "Fresh from local markets listings are for local market sellers.");
  }
  if (categoryId) {
    const { data: category, error } = await admin.from("local_market_categories")
      .select("id,unit_options").eq("id", categoryId).eq("is_active", true).maybeSingle();
    if (error) throw error;
    if (!category) throw new HttpError(400, "Choose an active produce category.");
    return category;
  }
  return null;
}

export async function GET() {
  try {
    const { vendor } = await requireVendor();
    await assertMarketSeller(vendor);
    const admin = supabaseAdmin();
    const [{ data: categories, error: categoriesError }, { data: listings, error: listingsError }] = await Promise.all([
      admin.from("local_market_categories").select("id,name,slug,unit_options")
        .eq("is_active", true).order("display_order").order("name"),
      admin.from("local_market_listings")
        .select("id,category_id,listing_type,unit,weight_value,weight_unit,pieces,packing,packing_other_text,price_cents,stock_qty,photo_path,status,rejection_reason,last_stock_update_at,updated_at,local_market_categories!inner(name)")
        .eq("seller_vendor_id", vendor.id).order("updated_at", { ascending: false }),
    ]);
    if (categoriesError) throw categoriesError;
    if (listingsError) throw listingsError;
    return Response.json({
      categories: categories ?? [],
      listings: (listings ?? []).map((listing) => ({
        ...listing,
        stock_qty: listing.listing_type === "single" && listing.unit === "per kg"
          ? listing.stock_qty / 2
          : listing.stock_qty,
        amountLabel: amountLabel(listing),
        photoUrl: catalogImageUrl(listing.photo_path, (path) =>
          admin.storage.from("product-images").getPublicUrl(path).data.publicUrl,
        ),
      })),
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}

async function saveListing(request: Request, isUpdate: boolean) {
  const { vendor } = await requireVendor();
  await assertMarketSeller(vendor);
  const form = await request.formData();
  const raw = {
    ...(typeof form.get("id") === "string" && form.get("id") ? { id: form.get("id") } : {}),
    categoryId: form.get("categoryId"),
    listingType: form.get("listingType"),
    unit: form.get("unit") || null,
    weightValue: form.get("weightValue") ? Number(form.get("weightValue")) : null,
    weightUnit: form.get("weightUnit") || null,
    pieces: form.get("pieces") ? Number(form.get("pieces")) : null,
    packing: form.get("packing"),
    packingOtherText: form.get("packingOtherText") || null,
    priceCents: Number(form.get("priceCents")),
    stockQty: Number(form.get("stockQty")),
  };
  const input = ListingInput.parse(raw);
  if (input.listingType === "single" && input.unit === "per kg") {
    if (input.stockQty > 5_000) throw new HttpError(400, "Stock cannot exceed 5,000 kg.");
    if (!Number.isInteger(input.stockQty * 2)) throw new HttpError(400, "Per-kg stock must use 0.5 kg increments.");
  } else if (!Number.isInteger(input.stockQty)) {
    throw new HttpError(400, "Stock must be a whole number for this listing type.");
  }
  if (isUpdate && !input.id) throw new HttpError(400, "Choose a listing to update.");
  if ((input.listingType === "single" && (!input.unit || input.weightValue !== null || input.pieces !== null))
    || (input.listingType === "weight" && (input.unit !== null || !input.weightValue || !input.weightUnit || input.pieces !== null))
    || (input.listingType === "pieces" && (input.unit !== null || input.weightValue !== null || !input.pieces))) {
    throw new HttpError(400, "Enter a complete amount for this listing type.");
  }
  if (input.packing === "other" && !input.packingOtherText) throw new HttpError(400, "Describe the other packing type.");
  if (input.packing !== "other" && input.packingOtherText) throw new HttpError(400, "Only describe packing when Other is selected.");
  const category = await assertMarketSeller(vendor, input.categoryId);
  if (input.listingType === "single" && !category?.unit_options.includes(input.unit!)) {
    throw new HttpError(400, "Choose a unit offered for this produce category.");
  }

  const admin = supabaseAdmin();
  let photoPath: string | null = null;
  const photo = form.get("photo");
  if (photo instanceof File && photo.size > 0) {
    if (photo.size > 5 * 1024 * 1024) throw new HttpError(400, "Photos must be 5 MB or smaller.");
    if (!["image/jpeg", "image/png", "image/webp"].includes(photo.type)) {
      throw new HttpError(400, "Upload a JPEG, PNG, or WebP photo.");
    }
    const processed = await sharp(Buffer.from(await photo.arrayBuffer()))
      .rotate()
      .resize(800, 800, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 84 })
      .toBuffer();
    photoPath = `fresh-market/${randomUUID()}.webp`;
    const { error: uploadError } = await admin.storage.from("product-images").upload(photoPath, processed, {
      contentType: "image/webp",
      cacheControl: "31536000",
      upsert: false,
    });
    if (uploadError) throw uploadError;
  }

  let existingPhotoPath: string | null = null;
  if (input.id && !photoPath) {
    const { data: existing, error } = await admin.from("local_market_listings")
      .select("photo_path").eq("id", input.id).eq("seller_vendor_id", vendor.id).maybeSingle();
    if (error) throw error;
    if (!existing) throw new HttpError(404, "Listing not found.");
    existingPhotoPath = existing.photo_path;
  }
  if (!photoPath && !existingPhotoPath) throw new HttpError(400, "Add a photo of the produce as it is packed.");

  try {
    const { data, error } = await admin.rpc("save_local_market_listing", {
      p_listing_id: input.id ?? null,
      p_vendor_id: vendor.id,
      p_category_id: input.categoryId,
      p_listing_type: input.listingType,
      p_unit: input.unit,
      p_weight_value: input.weightValue,
      p_weight_unit: input.weightUnit,
      p_pieces: input.pieces,
      p_packing: input.packing,
      p_packing_other_text: input.packingOtherText,
      p_price_cents: input.priceCents,
      p_stock_qty: input.stockQty,
      p_photo_path: photoPath ?? existingPhotoPath,
    });
    if (error) throw error;
    if (!data) throw new HttpError(500, "The listing could not be saved.");
    return Response.json({ listingId: data }, { status: input.id ? 200 : 201 });
  } catch (error) {
    if (photoPath) {
      const { error: cleanupError } = await admin.storage.from("product-images").remove([photoPath]);
      if (cleanupError) {
        throw new Error(`The listing could not be saved and its uploaded photo could not be removed: ${cleanupError.message}`);
      }
    }
    throw error;
  }
}

export async function POST(request: Request) {
  try {
    return await saveListing(request, false);
  } catch (error) {
    return toResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    return await saveListing(request, true);
  } catch (error) {
    return toResponse(error);
  }
}
