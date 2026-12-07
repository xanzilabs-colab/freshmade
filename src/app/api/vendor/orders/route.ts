import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { toResponse, HttpError } from "@/lib/errors";
import { transitionOrder, vendorAccept } from "@/lib/orders";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Action = z.object({
  orderId: z.string().uuid(),
  action: z.enum(["accept", "decline", "ready", "collected", "no_show"]),
  prepMinutes: z.number().int().min(0).max(240).optional(),
  pin: z.string().max(20).optional(),
});

export async function GET() {
  try {
    const { vendor } = await requireVendor();
    const { data, error } = await supabaseAdmin().from("orders")
      .select("id,number,status,fulfilment,total_cents,created_at,ready_eta,ready_at,prep_minutes,is_immediate,checkout_groups(contact_name,payment_method,payment_status),order_items(name_snapshot,quantity,line_total_cents,options_snapshot)")
      .eq("vendor_id", vendor.id).order("created_at", { ascending: false }).limit(100);
    if (error) throw error;
    const ids = (data ?? []).map((order) => order.id);
    const { data: pins, error: pinError } = ids.length
      ? await supabaseAdmin().from("order_pins").select("order_id,kind,pin").in("order_id", ids)
      : { data: [], error: null };
    if (pinError) throw pinError;
    const pinByOrder = new Map((pins ?? []).map((row) => [`${row.order_id}:${row.kind}`, row.pin]));
    return Response.json({ orders: (data ?? []).map((order) => ({
      ...order,
      handoverPin: pinByOrder.get(`${order.id}:${order.fulfilment === "delivery" ? "pickup" : "customer"}`) ?? null,
    })) });
  } catch (error) { return toResponse(error); }
}

export async function POST(request: Request) {
  try {
    const { vendor } = await requireVendor();
    const input = Action.parse(await request.json());
    const { data: current, error } = await supabaseAdmin().from("orders").select("id,status,fulfilment").eq("id", input.orderId).eq("vendor_id", vendor.id).single();
    if (error || !current) throw new HttpError(404, "Order not found.");
    const order = input.action === "accept"
      ? await vendorAccept(input.orderId, vendor.id, input.prepMinutes ?? vendor.default_prep_minutes)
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
