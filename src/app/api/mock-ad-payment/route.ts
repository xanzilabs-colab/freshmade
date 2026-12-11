import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Input = z.object({
  reference: z.string().uuid(),
  outcome: z.enum(["paid", "failed"]).default("paid"),
});

export async function POST(request: Request) {
  if (process.env.NODE_ENV === "production" || (process.env.PAYMENT_PROVIDER ?? "mock") !== "mock") {
    return Response.json({ error: "Mock payment is disabled." }, { status: 404 });
  }
  try {
    const { vendor } = await requireVendor();
    const input = Input.parse(await request.json());
    const admin = supabaseAdmin();
    const { data: campaign, error } = await admin.from("ad_campaigns")
      .select("id,status,payment_status")
      .eq("merchant_id", vendor.id)
      .eq("paystack_reference", input.reference)
      .maybeSingle();
    if (error) throw error;
    if (!campaign) throw new HttpError(404, "Campaign payment not found.");
    if (input.outcome === "failed") {
      const { error: failedError } = await admin.from("ad_campaigns").update({
        status: "rejected",
        rejection_reason: "Test payment failed.",
      }).eq("id", campaign.id).eq("status", "pending_payment");
      if (failedError) throw failedError;
      return Response.json({ status: "rejected" });
    }
    const { error: paidError } = await admin.from("ad_campaigns").update({
      payment_status: "paid",
      status: "pending_review",
    }).eq("id", campaign.id).eq("payment_status", "unpaid");
    if (paidError) throw paidError;
    return Response.json({ status: "pending_review" });
  } catch (error) {
    return toResponse(error);
  }
}
