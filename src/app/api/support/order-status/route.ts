import { z } from "zod";
import { getSettings } from "@/lib/settings";
import { HttpError, toResponse } from "@/lib/errors";
import { supportActor, supportSettingNumber } from "@/lib/support";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { formatOrderNumber } from "@/lib/order-number";

const Query = z.string().uuid();

export async function GET(request: Request) {
  try {
    const actor = await supportActor();
    const orderId = Query.parse(new URL(request.url).searchParams.get("orderId"));
    const { data: order, error } = await supabaseAdmin().from("orders")
      .select("id,number,service_number,status,created_at,customer_id,vendor_id,driver_id")
      .eq("id", orderId).maybeSingle();
    if (error) throw error;
    if (!order) throw new HttpError(404, "Order not found.");
    const belongsToActor = (actor.role === "customer" && order.customer_id === actor.userId)
      || (actor.role === "vendor" && actor.vendorId === order.vendor_id)
      || (actor.role === "driver" && order.driver_id === actor.userId);
    if (!belongsToActor) throw new HttpError(403, "That is not your order.");
    const settings = await getSettings();
    const days = supportSettingNumber(settings, "support_order_window_days", 14);
    const eligible = order.status !== "pending_payment" && Date.now() - Date.parse(order.created_at) <= days * 86_400_000;
    const { data: existing, error: existingError } = await supabaseAdmin().from("tickets")
      .select("id,number,status").eq("reporter_id", actor.userId).eq("order_id", orderId)
      .eq("kind", "order").eq("opened_by_admin", false)
      .in("status", ["open", "in_progress", "waiting_on_user"]).maybeSingle();
    if (existingError) throw existingError;
    return Response.json({ eligible, orderNumber: formatOrderNumber(order), existingTicket: existing ?? null });
  } catch (error) {
    return toResponse(error);
  }
}
