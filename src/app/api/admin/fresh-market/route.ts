import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { catalogImageUrl } from "@/lib/catalog-images";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Input = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("review_listing"),
    listingId: z.string().uuid(),
    decision: z.enum(["approve", "reject", "pause"]),
    reason: z.string().trim().max(500).nullable().optional(),
  }),
  z.object({
    action: z.literal("create_category"),
    name: z.string().trim().min(2).max(60),
    unitOptions: z.array(z.enum(["each", "per kg"])).min(1).max(2),
    requestId: z.string().uuid().optional(),
  }),
  z.object({
    action: z.literal("review_request"),
    requestId: z.string().uuid(),
    decision: z.enum(["approve", "reject"]),
    reason: z.string().trim().max(500).nullable().optional(),
  }),
  z.object({
    action: z.literal("set_category_active"),
    categoryId: z.string().uuid(),
    isActive: z.boolean(),
    reason: z.string().trim().min(1).max(500),
  }),
]);

export async function GET() {
  try {
    await requireRole("admin");
    const admin = supabaseAdmin();
    const [{ data: listings, error: listingError }, { data: categories, error: categoryError }, { data: requests, error: requestError }] = await Promise.all([
      admin.from("local_market_listings")
        .select("id,seller_vendor_id,category_id,listing_type,unit,weight_value,weight_unit,pieces,packing,packing_other_text,price_cents,stock_qty,photo_path,status,rejection_reason,rejected_photo_path,last_stock_update_at,created_at,updated_at,local_market_categories(name),vendors(business_name,slug,status)")
        .order("created_at", { ascending: false }),
      admin.from("local_market_categories").select("id,name,slug,unit_options,is_active,display_order,created_at")
        .order("display_order").order("name"),
      admin.from("local_market_requests").select("id,seller_vendor_id,requested_name,status,created_at,vendors(business_name)")
        .order("created_at", { ascending: false }),
    ]);
    if (listingError) throw listingError;
    if (categoryError) throw categoryError;
    if (requestError) throw requestError;
    return Response.json({
      listings: (listings ?? []).map((listing) => ({
        ...listing,
        photoUrl: catalogImageUrl(listing.photo_path, (path) =>
          admin.storage.from("product-images").getPublicUrl(path).data.publicUrl,
        ),
      })),
      categories: categories ?? [],
      requests: requests ?? [],
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}

function categorySlug(name: string) {
  return name.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

export async function POST(request: Request) {
  try {
    const actor = await requireRole("admin");
    const input = Input.parse(await request.json());
    const admin = supabaseAdmin();
    if (input.action === "review_listing") {
      if ((input.decision === "reject" || input.decision === "pause") && !input.reason) {
        throw new HttpError(400, "A reason is required for rejecting or pausing a listing.");
      }
      const { error } = await admin.rpc("review_local_market_listing", {
        p_actor: actor.id,
        p_listing_id: input.listingId,
        p_action: input.decision,
        p_reason: input.reason ?? null,
      });
      if (error) {
        if (error.message.includes("new_photo_required")) {
          throw new HttpError(409, "The seller must upload a new photo before this listing can be approved.");
        }
        if (error.message.includes("listing_not_found")) throw new HttpError(404, "Listing not found.");
        throw error;
      }
      return Response.json({ updated: true });
    }

    if (input.action === "create_category") {
      const { data: categoryId, error } = await admin.rpc("admin_create_local_market_category", {
        p_actor: actor.id,
        p_name: input.name,
        p_slug: categorySlug(input.name),
        p_unit_options: input.unitOptions,
        p_request_id: input.requestId ?? null,
      });
      if (error) {
        if (error.message.includes("request_not_found")) throw new HttpError(404, "Pending category request not found.");
        throw error;
      }
      const { data: category, error: categoryError } = await admin.from("local_market_categories")
        .select("id,name,slug,unit_options,is_active,display_order").eq("id", categoryId).single();
      if (categoryError) throw categoryError;
      return Response.json({ category }, { status: 201 });
    }

    if (input.action === "review_request") {
      if (input.decision === "reject" && !input.reason) throw new HttpError(400, "A reason is required to reject a category request.");
      const decision = input.decision === "approve" ? "approved" : "rejected";
      const { error } = await admin.rpc("admin_review_local_market_request", {
        p_actor: actor.id,
        p_request_id: input.requestId,
        p_decision: decision,
        p_reason: input.reason ?? null,
      });
      if (error) {
        if (error.message.includes("request_not_found")) throw new HttpError(404, "Pending category request not found.");
        throw error;
      }
      return Response.json({ updated: true });
    }

    const { error } = await admin.rpc("admin_set_local_market_category_active", {
      p_actor: actor.id,
      p_category_id: input.categoryId,
      p_is_active: input.isActive,
      p_reason: input.reason,
    });
    if (error) {
      if (error.message.includes("category_not_found")) throw new HttpError(404, "Produce category not found.");
      throw error;
    }
    return Response.json({ updated: true });
  } catch (error) {
    return toResponse(error);
  }
}
