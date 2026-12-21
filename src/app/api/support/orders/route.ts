import { getSettings } from "@/lib/settings";
import { HttpError, toResponse } from "@/lib/errors";
import { supportActor, supportSettingNumber } from "@/lib/support";
import { oneRelation } from "@/lib/supabase/relations";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { z } from "zod";
import { formatOrderNumber } from "@/lib/order-number";

export async function GET(request: Request) {
  try {
    const actor = await supportActor();
    const settings = await getSettings();
    const cutoff = new Date(Date.now() - supportSettingNumber(settings, "support_order_window_days", 14) * 86_400_000).toISOString();
    const admin = supabaseAdmin();
    const requestedOrderId = new URL(request.url).searchParams.get("orderId");
    const orderId = requestedOrderId ? z.string().uuid().parse(requestedOrderId) : null;
    let query = admin.from("orders")
      .select("id,number,service_number,status,fulfilment,total_cents,created_at,vendor_id,customer_id,driver_id,vendors(business_name),order_items(name_snapshot,quantity)")
      .gte("created_at", cutoff).neq("status", "pending_payment").order("created_at", { ascending: false }).limit(orderId ? 1 : 10);
    if (orderId) query = query.eq("id", orderId);
    if (actor.role === "customer") query = query.eq("customer_id", actor.userId);
    else if (actor.role === "vendor") query = query.eq("vendor_id", actor.vendorId!);
    else query = query.eq("driver_id", actor.userId);
    const { data, error } = await query;
    if (error) throw error;
    const orders = (data ?? []).map((order) => {
        const vendor = oneRelation(order.vendors);
        return {
          id: order.id,
          number: formatOrderNumber(order),
          status: order.status,
          fulfilment: order.fulfilment,
          totalCents: order.total_cents,
          createdAt: order.created_at,
          vendorName: vendor?.business_name ?? "Local shop",
          items: order.order_items.map((item) => ({ name: item.name_snapshot, quantity: item.quantity })),
        };
      });
    if (orderId) {
      if (!orders[0]) throw new HttpError(404, "This order is not available for a report.");
      return Response.json({ order: orders[0] }, { headers: { "Cache-Control": "private, no-store" } });
    }
    return Response.json({ orders }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}
