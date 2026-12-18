import { z } from "zod";
import { toResponse, HttpError } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const ListingId = z.string().uuid();

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    if (!ListingId.safeParse(id).success) throw new HttpError(404, "Listing image not found.");
    const admin = supabaseAdmin();
    const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { data: listing, error } = await admin.from("local_market_listings")
      .select("photo_path,local_market_categories!inner(is_active),vendors!inner(status,is_store_active)")
      .eq("id", id)
      .eq("status", "approved")
      .eq("is_available", true)
      .gt("stock_qty", 0)
      .gte("last_stock_update_at", cutoff)
      .eq("local_market_categories.is_active", true)
      .in("vendors.status", ["active", "proxy_approved"])
      .eq("vendors.is_store_active", true)
      .maybeSingle();
    if (error) throw error;
    if (!listing) throw new HttpError(404, "Listing image not found.");
    const { data: image, error: imageError } = await admin.storage.from("product-images").download(listing.photo_path);
    if (imageError) throw imageError;
    return new Response(image, {
      headers: {
        "Cache-Control": "public, max-age=300, stale-while-revalidate=60",
        "Content-Type": image.type.startsWith("image/") ? image.type : "application/octet-stream",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return toResponse(error);
  }
}
