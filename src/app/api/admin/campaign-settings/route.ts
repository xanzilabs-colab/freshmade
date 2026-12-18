import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const SectionId = z.enum([
  "hero", "quick_picks", "popular_near_you", "featured_stores", "current_offers",
  "mid_banner_anchor", "featured_partner", "food_near_you", "kotas_near_you",
  "sponsored_strip_anchor", "from_local_menus", "wings", "sponsored_collection_anchor",
  "fresh_bakes", "service_cards", "gardens_local_market", "all_stores",
]);

const PlacementInput = z.object({
  action: z.literal("save_placement"),
  id: z.string().trim().min(1).max(80),
  anchorSectionId: SectionId,
  anchorPosition: z.enum(["inside", "after"]),
  maxAdvertisers: z.number().int().min(1).max(20),
  rotationSeconds: z.number().int().min(0).max(60),
  maxDailyImpressions: z.number().int().min(1).max(1_000_000),
  pricePerDayCents: z.number().int().min(0),
  isEnabled: z.boolean(),
  reason: z.string().trim().min(3).max(300),
});

const SectionsInput = z.object({
  action: z.literal("reorder_sections"),
  sectionIds: z.array(SectionId).length(17),
  reason: z.string().trim().min(3).max(300),
}).superRefine((input, ctx) => {
  if (new Set(input.sectionIds).size !== 17) {
    ctx.addIssue({ code: "custom", path: ["sectionIds"], message: "Every homepage section must appear exactly once." });
  }
});

const SectionInput = z.object({
  action: z.literal("save_section"),
  id: SectionId,
  isEnabled: z.boolean(),
  reason: z.string().trim().min(3).max(300),
});

const PricingInput = z.object({
  action: z.literal("save_pricing"),
  id: z.string().uuid(),
  priceCents: z.number().int().min(0),
  isActive: z.boolean(),
  reason: z.string().trim().min(3).max(300),
});

const DiscountInput = z.object({
  action: z.literal("save_discount"),
  id: z.string().uuid(),
  discountPercent: z.number().min(0).max(100),
  isActive: z.boolean(),
  reason: z.string().trim().min(3).max(300),
});

const ApproveBookingInput = z.object({
  action: z.literal("approve_booking"),
  bookingId: z.string().uuid(),
  reason: z.string().trim().min(3).max(300),
});

const RejectBookingInput = z.object({
  action: z.literal("reject_booking"),
  bookingId: z.string().uuid(),
  reason: z.string().trim().min(3).max(300),
});

const Action = z.discriminatedUnion("action", [
  PlacementInput, SectionsInput, SectionInput, PricingInput, DiscountInput, ApproveBookingInput, RejectBookingInput,
]);

export async function GET() {
  try {
    await requireRole("admin");
    const admin = supabaseAdmin();
    const [
      { data: placements, error: placementError },
      { data: sections, error: sectionError },
      { data: pricing, error: pricingError },
      { data: discounts, error: discountError },
      { data: snapshots, error: snapshotError },
      { data: bookings, error: bookingError },
    ] = await Promise.all([
      admin.from("campaign_placements").select("*").order("booking_tab").order("id"),
      admin.from("homepage_sections").select("*").order("display_order"),
      admin.from("shop_visibility_pricing").select("*").order("type").order("duration_days"),
      admin.from("shop_visibility_discount_tiers").select("*").order("type").order("discount_from_days"),
      admin.from("section_snapshots").select("section_id,zone_id,card_ids,captured_at").order("captured_at", { ascending: false }).limit(200),
      admin.from("shop_visibility_bookings").select("id,vendor_id,type,duration_days,price_cents,payment_method,payment_status,status,starts_at,ends_at,created_at,vendors(business_name)").order("created_at", { ascending: false }).limit(100),
    ]);
    if (placementError) throw placementError;
    if (sectionError) throw sectionError;
    if (pricingError) throw pricingError;
    if (discountError) throw discountError;
    if (snapshotError) throw snapshotError;
    if (bookingError) throw bookingError;
    return Response.json({
      placements: placements ?? [],
      sections: sections ?? [],
      pricing: pricing ?? [],
      discounts: discounts ?? [],
      snapshots: snapshots ?? [],
      bookings: bookings ?? [],
    });
  } catch (error) {
    return toResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireRole("admin");
    const input = Action.parse(await request.json());
    const admin = supabaseAdmin();
    let target: string;
    let action: string;
    let before: unknown;
    let after: unknown;

    if (input.action === "save_placement") {
      const { data: current, error: readError } = await admin.from("campaign_placements").select("*").eq("id", input.id).maybeSingle();
      if (readError) throw readError;
      if (!current) throw new HttpError(404, "Campaign placement was not found.");
      if (input.isEnabled && current.booking_tab === "campaigns" && input.pricePerDayCents === 0) {
        throw new HttpError(400, "Set a price before enabling this campaign placement.");
      }
      before = current;
      const values = {
        anchor_section_id: input.anchorSectionId,
        anchor_position: input.anchorPosition,
        max_advertisers: input.maxAdvertisers,
        rotation_seconds: input.rotationSeconds,
        max_daily_impressions: input.maxDailyImpressions,
        price_per_day_cents: input.pricePerDayCents,
        is_enabled: input.isEnabled,
        updated_by: user.id,
        updated_at: new Date().toISOString(),
      };
      const { data, error } = await admin.from("campaign_placements").update(values).eq("id", input.id).select("*").single();
      if (error) throw error;
      after = data;
      target = `campaign_placements:${input.id}`;
      action = "campaign_placement_updated";
    } else if (input.action === "reorder_sections") {
      const { data: current, error: readError } = await admin.from("homepage_sections").select("*").order("display_order");
      if (readError) throw readError;
      before = current ?? [];
      const { error: reorderError } = await admin.rpc("reorder_homepage_sections", {
        p_section_ids: input.sectionIds,
        p_user: user.id,
      });
      if (reorderError) throw reorderError;
      const { data, error } = await admin.from("homepage_sections").select("*").order("display_order");
      if (error) throw error;
      after = data ?? [];
      target = "homepage_sections";
      action = "homepage_sections_reordered";
    } else if (input.action === "save_section") {
      const { data: current, error: readError } = await admin.from("homepage_sections").select("*").eq("id", input.id).maybeSingle();
      if (readError) throw readError;
      if (!current) throw new HttpError(404, "Homepage section was not found.");
      before = current;
      const { data, error } = await admin.from("homepage_sections").update({
        is_enabled: input.isEnabled,
        updated_by: user.id,
        updated_at: new Date().toISOString(),
      }).eq("id", input.id).select("*").single();
      if (error) throw error;
      after = data;
      target = `homepage_sections:${input.id}`;
      action = "homepage_section_updated";
    } else if (input.action === "save_pricing") {
      const { data: current, error: readError } = await admin.from("shop_visibility_pricing").select("*").eq("id", input.id).maybeSingle();
      if (readError) throw readError;
      if (!current) throw new HttpError(404, "Shop visibility price was not found.");
      before = current;
      const { data, error } = await admin.from("shop_visibility_pricing").update({
        price_cents: input.priceCents,
        is_active: input.isActive,
        updated_by: user.id,
        updated_at: new Date().toISOString(),
      }).eq("id", input.id).select("*").single();
      if (error) throw error;
      after = data;
      target = `shop_visibility_pricing:${input.id}`;
      action = "shop_visibility_pricing_updated";
    } else if (input.action === "save_discount") {
      const { data: current, error: readError } = await admin.from("shop_visibility_discount_tiers").select("*").eq("id", input.id).maybeSingle();
      if (readError) throw readError;
      if (!current) throw new HttpError(404, "Shop visibility discount tier was not found.");
      before = current;
      const { data, error } = await admin.from("shop_visibility_discount_tiers").update({
        discount_percent: input.discountPercent,
        is_active: input.isActive,
        updated_by: user.id,
        updated_at: new Date().toISOString(),
      }).eq("id", input.id).select("*").single();
      if (error) throw error;
      after = data;
      target = `shop_visibility_discount_tiers:${input.id}`;
      action = "shop_visibility_discount_updated";
    } else {
      const { data: current, error: readError } = await admin.from("shop_visibility_bookings")
        .select("*").eq("id", input.bookingId).maybeSingle();
      if (readError) throw readError;
      if (!current) throw new HttpError(404, "Shop visibility booking was not found.");
      before = current;
      if (input.action === "approve_booking") {
        if (current.status !== "pending_review" || current.payment_status !== "paid") {
          throw new HttpError(409, "Only paid bookings awaiting review can be approved.");
        }
        const startsAt = new Date();
        const endsAt = new Date(startsAt.getTime() + current.duration_days * 24 * 60 * 60_000);
        const { data, error } = await admin.from("shop_visibility_bookings").update({
          status: "active",
          starts_at: startsAt.toISOString(),
          ends_at: endsAt.toISOString(),
          approved_at: startsAt.toISOString(),
        }).eq("id", current.id).eq("status", "pending_review").select("*").maybeSingle();
        if (error) throw error;
        if (!data) throw new HttpError(409, "This booking changed before it could be approved.");
        after = data;
      } else {
        if (!["pending_review", "pending_payment"].includes(current.status)) {
          throw new HttpError(409, "Only pending bookings can be rejected.");
        }
        const { data, error } = await admin.from("shop_visibility_bookings").update({
          status: "rejected",
          moderation_note: input.reason ?? null,
        }).eq("id", current.id).in("status", ["pending_review", "pending_payment"]).select("*").maybeSingle();
        if (error) throw error;
        if (!data) throw new HttpError(409, "This booking changed before it could be rejected.");
        after = data;
      }
      target = `shop_visibility_bookings:${input.bookingId}`;
      action = `shop_visibility_${input.action}`;
    }

    const { error: auditError } = await admin.from("admin_audit").insert({
      actor_id: user.id,
      action,
      target,
      details: { reason: input.reason, before, after },
    });
    if (auditError) throw auditError;
    return Response.json({ saved: true });
  } catch (error) {
    return toResponse(error);
  }
}
