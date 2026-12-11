import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("approve"), campaignId: z.string().uuid(), confirmPayment: z.boolean().default(false) }),
  z.object({ action: z.literal("reject"), campaignId: z.string().uuid(), reason: z.string().trim().max(300).optional() }),
]);

export async function GET() {
  try {
    await requireRole("admin");
    const admin = supabaseAdmin();
    const { data, error } = await admin.from("ad_campaigns")
      .select("*,vendors(business_name)")
      .order("created_at", { ascending: false }).limit(500);
    if (error) throw error;
    return Response.json({ campaigns: data ?? [] });
  } catch (error) {
    return toResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireRole("admin");
    const input = Action.parse(await request.json());
    const admin = supabaseAdmin();
    const { data: campaign, error: readError } = await admin.from("ad_campaigns")
      .select("id,status,payment_method,payment_status,duration_hours")
      .eq("id", input.campaignId).maybeSingle();
    if (readError) throw readError;
    if (!campaign) throw new HttpError(404, "Campaign not found.");
    if (input.action === "approve") {
      if (!["pending_review", "pending_payment"].includes(campaign.status)) {
        throw new HttpError(409, "This campaign is no longer awaiting approval.");
      }
      if (campaign.payment_method === "manual_eft_cash" && !input.confirmPayment) {
        throw new HttpError(409, "Confirm receipt of the Cash/EFT payment before approval.");
      }
      const now = new Date();
      const expires = new Date(now.getTime() + campaign.duration_hours * 60 * 60_000);
      const { error } = await admin.from("ad_campaigns").update({
        status: "active",
        payment_status: "paid",
        approved_at: now.toISOString(),
        starts_at: now.toISOString(),
        expires_at: expires.toISOString(),
      }).eq("id", campaign.id).in("status", ["pending_review", "pending_payment"]);
      if (error) throw error;
    } else {
      const { error } = await admin.from("ad_campaigns").update({
        status: "rejected",
        rejection_reason: input.reason ?? null,
      }).eq("id", campaign.id).in("status", ["pending_review", "pending_payment"]);
      if (error) throw error;
    }
    const { error: auditError } = await admin.from("admin_audit").insert({
      actor_id: user.id,
      action: `ad_campaign_${input.action}`,
      target: input.campaignId,
      details: input.action === "reject" ? { reason: input.reason ?? null } : { confirmPayment: input.confirmPayment },
    });
    if (auditError) throw auditError;
    return Response.json({ saved: true });
  } catch (error) {
    return toResponse(error);
  }
}
