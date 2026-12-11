import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { getPayments } from "@/lib/payments";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Input = z.object({ reference: z.string().uuid() });

export async function POST(request: Request) {
  try {
    const { vendor } = await requireVendor();
    const { reference } = Input.parse(await request.json());
    const admin = supabaseAdmin();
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
    const { error: updateError } = await admin.from("ad_campaigns").update({
      payment_status: "paid",
      status: "pending_review",
    }).eq("id", campaign.id).eq("payment_status", "unpaid");
    if (updateError) throw updateError;
    return Response.json({ status: "pending_review" });
  } catch (error) {
    return toResponse(error);
  }
}
