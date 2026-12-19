import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { getPayments } from "@/lib/payments";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { vendorCanManageAdCampaigns } from "@/lib/vendor-menu-access";

const Input = z.object({ reference: z.string().uuid() });

export async function POST(request: Request) {
  try {
    const { vendor } = await requireVendor();
    const admin = supabaseAdmin();
    if (!await vendorCanManageAdCampaigns(admin, vendor.id, vendor.category_id)) {
      throw new HttpError(403, "Ad campaigns are only available to vendors with a manual menu. Use Shop visibility instead.");
    }
    const { reference } = Input.parse(await request.json());
    const { data: campaign, error } = await admin.from("ad_campaigns")
      .select("id,merchant_id,price,payment_status,status")
      .eq("merchant_id", vendor.id)
      .eq("paystack_reference", reference)
      .maybeSingle();
    if (error) throw error;
    if (!campaign) throw new HttpError(404, "Campaign payment not found.");
    if (campaign.payment_status === "paid") return Response.json({ status: campaign.status });

    const provider = getPayments();
    if (!provider.verifyTransaction) throw new HttpError(503, "This payment provider cannot verify ad payments.");
    const event = await provider.verifyTransaction(reference);
    if (event.reference !== reference || event.status !== "paid" || event.amountCents !== Math.round(Number(campaign.price) * 100)) {
      throw new HttpError(409, "We could not verify this campaign payment.");
    }
    const { data: status, error: updateError } = await admin.rpc("activate_paid_ad_campaign", {
      p_campaign_id: campaign.id,
    });
    if (updateError) throw updateError;
    return Response.json({ status: status ?? "active" });
  } catch (error) {
    return toResponse(error);
  }
}
