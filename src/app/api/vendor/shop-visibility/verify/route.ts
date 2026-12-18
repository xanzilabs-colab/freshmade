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
    const { data: booking, error } = await admin.from("shop_visibility_bookings")
      .select("id,vendor_id,price_cents,payment_status,status")
      .eq("vendor_id", vendor.id)
      .eq("paystack_reference", reference)
      .maybeSingle();
    if (error) throw error;
    if (!booking) throw new HttpError(404, "Shop visibility payment not found.");
    if (booking.payment_status === "paid") return Response.json({ status: booking.status });

    const provider = getPayments();
    if (!provider.verifyTransaction) throw new HttpError(503, "This payment provider cannot verify shop visibility payments.");
    const event = await provider.verifyTransaction(reference);
    if (event.reference !== reference || event.status !== "paid" || event.amountCents !== booking.price_cents) {
      throw new HttpError(409, "We could not verify this shop visibility payment.");
    }
    const { data: updated, error: updateError } = await admin.from("shop_visibility_bookings").update({
      payment_status: "paid",
      status: "pending_review",
    }).eq("id", booking.id).eq("payment_status", "unpaid").eq("status", "pending_payment")
      .select("status").maybeSingle();
    if (updateError) throw updateError;
    return Response.json({ status: updated?.status ?? "pending_review" });
  } catch (error) {
    return toResponse(error);
  }
}
