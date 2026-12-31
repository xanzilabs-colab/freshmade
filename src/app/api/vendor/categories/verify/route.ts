import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { getPayments } from "@/lib/payments";
import { activateVendorCategorySubscription } from "@/lib/vendor-category-billing";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Input = z.object({ reference: z.string().uuid() });

export async function POST(request: Request) {
  try {
    const { vendor } = await requireVendor();
    const { reference } = Input.parse(await request.json());
    const admin = supabaseAdmin();
    const { data: charge, error } = await admin.from("vendor_category_subscriptions")
      .select("id,status,amount_cents").eq("vendor_id", vendor.id).eq("reference", reference).maybeSingle();
    if (error) throw error;
    if (!charge) throw new HttpError(404, "Category payment not found.");
    if (charge.status === "active") return Response.json({ status: "active" });
    const provider = getPayments();
    if (!provider.verifyTransaction) throw new HttpError(503, "Paystack payment verification is not available.");
    const event = await provider.verifyTransaction(reference);
    if (event.reference !== reference || event.amountCents !== charge.amount_cents || (event.currency && event.currency !== "ZAR")) {
      throw new HttpError(409, "The category payment could not be verified.");
    }
    if (event.status !== "paid") {
      if (event.status === "failed") {
        const { error: failError } = await admin.from("vendor_category_subscriptions")
          .update({ status: "cancelled", updated_at: new Date().toISOString() })
          .eq("id", charge.id).eq("status", "pending_payment");
        if (failError) throw failError;
      }
      return Response.json({ status: event.status === "failed" ? "failed" : "pending" }, { status: 202 });
    }
    const result = await activateVendorCategorySubscription(admin, provider, reference, event);
    return Response.json(result, { status: result.status === "active" ? 200 : 202 });
  } catch (error) {
    return toResponse(error);
  }
}
