import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Claim = z.object({ orderId: z.string().uuid() });
export async function GET() {
  try {
    const user = await requireRole("driver");
    const admin = supabaseAdmin();
    const [{ data: board, error }, { data: active, error: activeError }] = await Promise.all([
      admin.from("orders").select("id,number,status,fulfilment,total_cents,delivery_fee_cents,created_at,ready_eta,vendor_id,vendors(business_name,whatsapp_e164),order_items(name_snapshot,quantity)")
        .is("driver_id", null).eq("fulfilment", "delivery").in("status", ["preparing", "ready"]).order("ready_eta", { ascending: true }).limit(50),
      admin.from("orders").select("id,number,status,fulfilment,total_cents,ready_eta,vendor_id,group_id,vendors(business_name,whatsapp_e164),order_items(name_snapshot,quantity),checkout_groups(contact_name,contact_phone_e164,delivery_landmark,delivery_note)")
        .eq("driver_id", user.id).in("status", ["preparing", "ready", "picked_up", "out_for_delivery"]).order("driver_claimed_at", { ascending: true }),
    ]);
    if (error) throw error;
    if (activeError) throw activeError;
    const vendorIds = [...new Set([...(board ?? []), ...(active ?? [])].map((order) => order.vendor_id))];
    const { data: pins, error: pinError } = await admin.from("vendor_pin_v").select("vendor_id,lat,lng,landmark_note,entrance_photo_path").in("vendor_id", vendorIds);
    if (pinError) throw pinError;
    const groupIds = [...new Set((active ?? []).map((order) => order.group_id))];
    const { data: dropoffs, error: dropoffError } = groupIds.length
      ? await admin.from("group_dropoff_v").select("group_id,lat,lng,delivery_landmark,delivery_note,contact_name,contact_phone_e164").in("group_id", groupIds)
      : { data: [], error: null };
    if (dropoffError) throw dropoffError;
    const activeIds = (active ?? []).filter((order) => ["ready", "picked_up", "out_for_delivery"].includes(order.status)).map((order) => order.id);
    const { data: pickupPins, error: pickupPinError } = activeIds.length
      ? await admin.from("order_pins").select("order_id,pin").eq("kind", "pickup").in("order_id", activeIds)
      : { data: [], error: null };
    if (pickupPinError) throw pickupPinError;
    const byVendor = new Map((pins ?? []).map((pin) => [pin.vendor_id, pin]));
    const byGroup = new Map((dropoffs ?? []).map((dropoff) => [dropoff.group_id, dropoff]));
    const byPickupPin = new Map((pickupPins ?? []).map((pin) => [pin.order_id, pin.pin]));
    return Response.json({
      board: (board ?? []).map((order) => ({ ...order, pickup: byVendor.get(order.vendor_id) ?? null })),
      active: (active ?? []).map((order) => ({ ...order, pickup: byVendor.get(order.vendor_id) ?? null, dropoff: byGroup.get(order.group_id) ?? null, pickupPin: byPickupPin.get(order.id) ?? null })),
    });
  } catch (error) { return toResponse(error); }
}

export async function POST(request: Request) {
  try {
    const user = await requireRole("driver");
    const { orderId } = Claim.parse(await request.json());
    const admin = supabaseAdmin();
    const { data: order, error } = await admin.from("orders").update({ driver_id: user.id, driver_claimed_at: new Date().toISOString() })
      .eq("id", orderId).is("driver_id", null).eq("fulfilment", "delivery").in("status", ["preparing", "ready"]).select("id,status").maybeSingle();
    if (error) throw error;
    if (!order) throw new HttpError(409, "Another rider has already claimed this order. Refresh the board.");
    const { error: eventError } = await admin.from("order_events").insert({ order_id: orderId, actor_id: user.id, actor_role: "driver", from_status: order.status, to_status: order.status, note: "claimed" });
    if (eventError) throw eventError;
    return Response.json({ order });
  } catch (error) { return toResponse(error); }
}
