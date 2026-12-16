import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { toResponse, HttpError } from "@/lib/errors";
import { transitionOrder, vendorAccept } from "@/lib/orders";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { southAfricanDayBounds } from "@/lib/south-africa-date";

const Action = z.object({
  orderId: z.string().uuid(),
  action: z.enum(["accept", "decline", "ready", "collected", "no_show"]),
  prepMinutes: z.number().int().min(0).max(240).optional(),
  pin: z.string().max(20).optional(),
});

export async function GET() {
  try {
    const { vendor } = await requireVendor();
    if (vendor.platform_managed) throw new HttpError(403, "Orders for this shop are managed in the admin app.");
    const admin = supabaseAdmin();
    const selection = "id,number,status,fulfilment,total_cents,group_id,payment_method,payment_option,payment_status,amount_received,created_at,delivered_at,ready_eta,ready_at,prep_minutes,is_immediate,checkout_groups(contact_name,payment_method,payment_status),order_items(name_snapshot,quantity,line_total_cents,options_snapshot)";
    const { start, end } = southAfricanDayBounds();
    const [{ data: recentOrders, error: recentError }, { data: inTransitOrders, error: inTransitError }, { data: completedToday, error: completedError }] = await Promise.all([
      admin.from("orders").select(selection).eq("vendor_id", vendor.id).order("created_at", { ascending: false }).limit(100),
      admin.from("orders").select(selection).eq("vendor_id", vendor.id).in("status", ["picked_up", "out_for_delivery"])
        .order("created_at", { ascending: false }).limit(1000),
      admin.from("orders").select(selection).eq("vendor_id", vendor.id).in("status", ["delivered", "collected"])
        .gte("delivered_at", start).lt("delivered_at", end).order("delivered_at", { ascending: false }).limit(1000),
    ]);
    if (recentError) throw recentError;
    if (inTransitError) throw inTransitError;
    if (completedError) throw completedError;
    const orders = Array.from(new Map([...(recentOrders ?? []), ...(inTransitOrders ?? []), ...(completedToday ?? [])].map((order) => [order.id, order])).values())
      .sort((left, right) => new Date(right.created_at).getTime() - new Date(left.created_at).getTime());
    const ids = orders.filter((order) => order.status === "ready").map((order) => order.id);
    const groupIds = [...new Set(orders.map((order) => order.group_id))];
    const [{ data: pins, error: pinError }, { data: dropoffs, error: dropoffError }] = await Promise.all([
      ids.length
        ? admin.from("order_pins").select("order_id,kind,pin").in("order_id", ids)
        : Promise.resolve({ data: [], error: null }),
      groupIds.length
        ? admin.from("group_dropoff_v").select("group_id,lat,lng,delivery_landmark,delivery_note").in("group_id", groupIds)
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (pinError) throw pinError;
    if (dropoffError) throw dropoffError;
    const pinByOrder = new Map((pins ?? []).map((row) => [`${row.order_id}:${row.kind}`, row.pin]));
    const dropoffByGroup = new Map((dropoffs ?? []).map((dropoff) => [dropoff.group_id, dropoff]));
    return Response.json({ orders: orders.map((order) => ({
      ...order,
      dropoff: dropoffByGroup.get(order.group_id) ?? null,
      handoverPin: pinByOrder.get(`${order.id}:${order.fulfilment === "delivery" ? "pickup" : "customer"}`) ?? null,
    })) });
  } catch (error) { return toResponse(error); }
}

export async function POST(request: Request) {
  try {
    const { vendor } = await requireVendor();
    if (vendor.platform_managed) throw new HttpError(403, "Orders for this shop are managed in the admin app.");
    const input = Action.parse(await request.json());
    const { data: current, error } = await supabaseAdmin().from("orders").select("id,status,fulfilment").eq("id", input.orderId).eq("vendor_id", vendor.id).single();
    if (error || !current) throw new HttpError(404, "Order not found.");
    const order = input.action === "accept"
      ? await vendorAccept(input.orderId, vendor.id, input.prepMinutes)
      : await transitionOrder({
          orderId: input.orderId,
          to: input.action === "decline" ? "declined" : input.action === "ready" ? "ready" : input.action === "collected" ? "collected" : "no_show",
          actor: { role: "vendor", vendorId: vendor.id },
          ...(input.pin ? { pin: input.pin } : {}),
          ...(input.action === "decline" ? { note: "Declined by vendor" } : {}),
        });
    return Response.json({ order });
  } catch (error) { return toResponse(error); }
}
