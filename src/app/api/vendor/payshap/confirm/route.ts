import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { onlyPayShapEnabled } from "@/lib/env";
import { notifyOrderEvent } from "@/lib/notify";

const Input = z.object({
  orderId: z.string().uuid(),
  action: z.enum(["confirm", "not_received"]),
});

export async function POST(request: Request) {
  try {
    if (!onlyPayShapEnabled()) throw new HttpError(409, "PayShap payment confirmation is disabled.");
    const { user, vendor } = await requireVendor();
    const input = Input.parse(await request.json());
    const admin = supabaseAdmin();
    const { data: order, error } = await admin.from("orders")
      .select("id,vendor_id,status")
      .eq("id", input.orderId)
      .eq("vendor_id", vendor.id)
      .maybeSingle();
    if (error) throw error;
    if (!order) throw new HttpError(404, "Order not found.");

    if (input.action === "not_received") {
      await admin.from("order_events").insert({
        order_id: order.id,
        actor_id: user.id,
        actor_role: "vendor",
        from_status: "awaiting_payment_confirmation",
        to_status: "awaiting_payment_confirmation",
        note: "Vendor reported payment not received",
      });
      return Response.json({ reported: true });
    }

    const { data, error: rpcError } = await admin.rpc("confirm_payshap_payment", {
      p_order: input.orderId,
      p_actor: user.id,
    });
    if (rpcError) {
      const messages: Record<string, string> = {
        order_cancelled: "This order was cancelled.",
        payment_confirmation_expired: "The 15-minute payment confirmation window has expired.",
        payment_confirmation_not_pending: "This payment is no longer awaiting confirmation.",
        not_payshap: "This order was not paid with PayShap.",
      };
      throw new HttpError(409, messages[rpcError.message] ?? "Could not confirm payment.");
    }
    await notifyOrderEvent(input.orderId, "awaiting_vendor").catch((reason) => {
      console.error("Could not notify after PayShap confirmation.", reason);
    });
    return Response.json({ confirmed: data });
  } catch (error) {
    return toResponse(error);
  }
}
