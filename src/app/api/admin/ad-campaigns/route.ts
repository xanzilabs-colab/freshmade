import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("approve"), campaignId: z.string().uuid(), confirmPayment: z.boolean().default(false) }),
  z.object({ action: z.literal("reject"), campaignId: z.string().uuid(), reason: z.string().trim().max(300).optional() }),
  z.object({ action: z.literal("approve_visibility"), bookingId: z.string().uuid() }),
  z.object({ action: z.literal("reject_visibility"), bookingId: z.string().uuid(), reason: z.string().trim().max(300).optional() }),
  z.object({ action: z.literal("pause"), campaignId: z.string().uuid() }),
  z.object({ action: z.literal("resume"), campaignId: z.string().uuid() }),
  z.object({ action: z.literal("remove"), campaignId: z.string().uuid() }),
  z.object({ action: z.literal("save_note"), campaignId: z.string().uuid(), note: z.string().trim().max(2_000) }),
]);

export async function GET() {
  try {
    await requireRole("admin");
    const admin = supabaseAdmin();
    const [
      { data: campaigns, error },
      { data: visibilityBookings, error: visibilityError },
      { data: pendingVisibilityBookings, error: pendingVisibilityError },
    ] = await Promise.all([
      admin.from("ad_campaigns").select("*,vendors(business_name)").order("created_at", { ascending: false }).limit(500),
      admin.from("shop_visibility_bookings")
        .select("id,vendor_id,type,product_id,products(name),duration_days,price_cents,payment_method,payment_status,status,created_at,starts_at,ends_at,vendors(business_name)")
        .order("created_at", { ascending: false }).limit(100),
      admin.from("shop_visibility_bookings")
        .select("id,vendor_id,type,product_id,products(name),duration_days,price_cents,payment_method,payment_status,status,created_at,starts_at,ends_at,vendors(business_name)")
        .eq("status", "pending_review").eq("payment_status", "paid")
        .order("created_at", { ascending: false }).limit(500),
    ]);
    if (error) throw error;
    if (visibilityError) throw visibilityError;
    if (pendingVisibilityError) throw pendingVisibilityError;
    return Response.json({
      campaigns: campaigns ?? [],
      visibilityBookings: visibilityBookings ?? [],
      pendingVisibilityBookings: pendingVisibilityBookings ?? [],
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

    if (input.action === "approve_visibility" || input.action === "reject_visibility") {
      const { data: booking, error: readError } = await admin.from("shop_visibility_bookings")
        .select("*").eq("id", input.bookingId).maybeSingle();
      if (readError) throw readError;
      if (!booking) throw new HttpError(404, "Shop visibility booking was not found.");

      let updated: unknown;
      if (input.action === "approve_visibility") {
        if (booking.status !== "pending_review" || booking.payment_status !== "paid") {
          throw new HttpError(409, "Only paid bookings awaiting review can be approved.");
        }
        const startsAt = new Date();
        const endsAt = new Date(startsAt.getTime() + booking.duration_days * 24 * 60 * 60_000);
        const { data, error } = await admin.from("shop_visibility_bookings").update({
          status: "active",
          starts_at: startsAt.toISOString(),
          ends_at: endsAt.toISOString(),
          approved_at: startsAt.toISOString(),
        }).eq("id", booking.id).eq("status", "pending_review").select("id").maybeSingle();
        if (error) throw error;
        if (!data) throw new HttpError(409, "This booking changed before it could be approved.");
        updated = data;
      } else {
        if (booking.status !== "pending_review") {
          throw new HttpError(409, "Only bookings awaiting review can be rejected.");
        }
        const { data, error } = await admin.from("shop_visibility_bookings").update({
          status: "rejected",
          moderation_note: input.reason ?? null,
        }).eq("id", booking.id).eq("status", "pending_review").select("id").maybeSingle();
        if (error) throw error;
        if (!data) throw new HttpError(409, "This booking changed before it could be rejected.");
        updated = data;
      }

      const { error: auditError } = await admin.from("admin_audit").insert({
        actor_id: user.id,
        action: input.action === "approve_visibility" ? "shop_visibility_approve_booking" : "shop_visibility_reject_booking",
        target: `shop_visibility_bookings:${booking.id}`,
        details: { reason: input.action === "reject_visibility" ? input.reason ?? null : null, before: booking, after: updated },
      });
      if (auditError) throw auditError;
      return Response.json({ saved: true });
    }

    const { data: campaign, error: readError } = await admin.from("ad_campaigns")
      .select("id,status,payment_method,payment_status,duration_hours,starts_at,expires_at,moderation_note")
      .eq("id", input.campaignId).maybeSingle();
    if (readError) throw readError;
    if (!campaign) throw new HttpError(404, "Campaign not found.");

    let auditDetails: Record<string, unknown> = {};
    if (input.action === "save_note") {
      const { error } = await admin.from("ad_campaigns")
        .update({ moderation_note: input.note })
        .eq("id", campaign.id);
      if (error) throw error;
      auditDetails = { note: input.note };
    } else if (input.action === "approve") {
      if (!["pending_review", "pending_payment"].includes(campaign.status)) {
        throw new HttpError(409, "This campaign is no longer awaiting payment confirmation.");
      }
      if (campaign.payment_method === "manual_eft_cash") {
        if (!input.confirmPayment) throw new HttpError(409, "Confirm receipt of the Cash/EFT payment before approval.");
      } else if (campaign.payment_status !== "paid") {
        throw new HttpError(409, "This campaign cannot go live until payment is confirmed.");
      }
      const now = new Date();
      const startsAt = campaign.starts_at ?? now.toISOString();
      const expiresAt = campaign.expires_at ?? new Date(Date.parse(startsAt) + campaign.duration_hours * 60 * 60_000).toISOString();
      const { data: updated, error } = await admin.from("ad_campaigns").update({
        status: "active",
        payment_status: "paid",
        approved_at: now.toISOString(),
        starts_at: startsAt,
        expires_at: expiresAt,
      }).eq("id", campaign.id).in("status", ["pending_review", "pending_payment"]).select("id").maybeSingle();
      if (error) throw error;
      if (!updated) throw new HttpError(409, "This campaign changed before it could be approved.");
      auditDetails = { confirmPayment: input.confirmPayment, paymentMethod: campaign.payment_method };
    } else if (input.action === "reject") {
      if (!["pending_review", "pending_payment"].includes(campaign.status)) {
        throw new HttpError(409, "Only campaigns awaiting payment or review can be rejected.");
      }
      const { error } = await admin.from("ad_campaigns").update({
        status: "rejected",
        rejection_reason: input.reason ?? null,
      }).eq("id", campaign.id).in("status", ["pending_review", "pending_payment"]);
      if (error) throw error;
      auditDetails = { reason: input.reason ?? null };
    } else if (input.action === "pause") {
      if (campaign.status !== "active") throw new HttpError(409, "Only live campaigns can be paused.");
      const { error } = await admin.from("ad_campaigns").update({ status: "paused" })
        .eq("id", campaign.id).eq("status", "active");
      if (error) throw error;
    } else if (input.action === "resume") {
      if (campaign.status !== "paused" || !campaign.expires_at || Date.parse(campaign.expires_at) <= Date.now()) {
        throw new HttpError(409, "Only paused campaigns with remaining time can be resumed.");
      }
      const { error } = await admin.from("ad_campaigns").update({ status: "active" })
        .eq("id", campaign.id).eq("status", "paused");
      if (error) throw error;
    } else {
      if (campaign.status === "removed") throw new HttpError(409, "This campaign has already been removed.");
      const { error } = await admin.from("ad_campaigns").update({ status: "removed" })
        .eq("id", campaign.id);
      if (error) throw error;
    }

    const { error: auditError } = await admin.from("admin_audit").insert({
      actor_id: user.id,
      action: input.action === "save_note" ? "ad_campaign_moderation_note" : `ad_campaign_${input.action}`,
      target: input.campaignId,
      details: auditDetails,
    });
    if (auditError) throw auditError;
    return Response.json({ saved: true });
  } catch (error) {
    return toResponse(error);
  }
}
