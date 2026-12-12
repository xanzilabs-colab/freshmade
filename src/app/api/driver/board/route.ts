import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { notifyOrderEvent } from "@/lib/notify";

const Claim = z.object({ orderId: z.string().uuid() });
const DEMO_DROPOFF = {
  lat: -24.205,
  lng: 29.505,
  delivery_landmark: "Fictional demo delivery point",
  delivery_note: "Demo destination; no real customer.",
  contact_name: "Demo Customer",
  contact_phone_e164: null,
};

export async function GET() {
  try {
    const user = await requireRole("driver");
    const admin = supabaseAdmin();
    const { data: driverProfile, error: profileError } = await admin.from("driver_profiles")
      .select("is_demo,is_livestock_courier,vehicle_type,is_cod_enabled,unremitted_cash_debt").eq("user_id", user.id).single();
    if (profileError) throw profileError;
    const isDemo = driverProfile.is_demo;
    const availableQuery = admin.from("orders").select("id,number,status,fulfilment,is_livestock_order,total_cents,amount_received,delivery_fee_cents,driver_payout,distance_km,payment_option,payment_status,created_at,ready_eta,vendor_id,vendors(business_name,whatsapp_e164),order_items(name_snapshot,quantity,options_snapshot)")
      .is("driver_id", null).eq("is_demo", isDemo).eq("is_livestock_order", false).eq("fulfilment", "delivery").in("status", ["preparing", "ready"]).order("ready_eta", { ascending: true }).limit(50);
    const [{ data: board, error }, { data: active, error: activeError }] = await Promise.all([
      availableQuery,
      admin.from("orders").select("id,number,status,fulfilment,is_livestock_order,total_cents,amount_received,delivery_fee_cents,driver_payout,distance_km,payment_option,payment_status,ready_eta,vendor_id,group_id,vendors(business_name,whatsapp_e164),order_items(name_snapshot,quantity,options_snapshot)")
        .eq("driver_id", user.id).eq("is_demo", isDemo).in("status", ["preparing", "ready", "picked_up", "out_for_delivery"]).order("driver_claimed_at", { ascending: true }),
    ]);
    if (error) throw error;
    if (activeError) throw activeError;
    let livestockBoard = [] as NonNullable<typeof board>;
    if (driverProfile.is_livestock_courier && driverProfile.vehicle_type === "van") {
      const { data, error: livestockError } = await admin.from("orders")
        .select("id,number,status,fulfilment,is_livestock_order,total_cents,amount_received,delivery_fee_cents,driver_payout,distance_km,payment_option,payment_status,created_at,ready_eta,vendor_id,vendors(business_name,whatsapp_e164),order_items(name_snapshot,quantity,options_snapshot)")
        .is("driver_id", null).eq("is_demo", isDemo).eq("is_livestock_order", true).eq("fulfilment", "delivery")
        .in("status", ["preparing", "ready"]).order("ready_eta", { ascending: true }).limit(50);
      if (livestockError) throw livestockError;
      livestockBoard = data ?? [];
    }
    const availableOrders = [...(board ?? []), ...livestockBoard]
      .filter((order) => order.payment_option !== "cash_delivery" || (driverProfile.is_cod_enabled && driverProfile.unremitted_cash_debt < 500))
      .sort((a, b) => (a.ready_eta ?? "").localeCompare(b.ready_eta ?? ""));
    const vendorIds = [...new Set([...availableOrders, ...(active ?? [])].map((order) => order.vendor_id))];
    const { data: pins, error: pinError } = await admin.from("vendor_pin_v").select("vendor_id,lat,lng,landmark_note,entrance_photo_path").in("vendor_id", vendorIds);
    if (pinError) throw pinError;
    const groupIds = [...new Set((active ?? []).map((order) => order.group_id))];
    const { data: dropoffs, error: dropoffError } = groupIds.length
      ? await admin.from("group_dropoff_v").select("group_id,lat,lng,delivery_landmark,delivery_note,contact_name,contact_phone_e164").in("group_id", groupIds)
      : { data: [], error: null };
    if (dropoffError) throw dropoffError;
    const activeIds = (active ?? []).filter((order) => ["ready", "picked_up", "out_for_delivery"].includes(order.status)).map((order) => order.id);
    const [{ data: pickupPins, error: pickupPinError }, { data: deliveryPins, error: deliveryPinError }] = activeIds.length
      ? await Promise.all([
        admin.from("order_pins").select("order_id,pin").eq("kind", "pickup").in("order_id", activeIds),
        isDemo ? admin.from("order_pins").select("order_id,pin").eq("kind", "customer").in("order_id", activeIds) : Promise.resolve({ data: [], error: null }),
      ])
      : [{ data: [], error: null }, { data: [], error: null }];
    if (pickupPinError) throw pickupPinError;
    if (deliveryPinError) throw deliveryPinError;
    const byVendor = new Map((pins ?? []).map((pin) => [pin.vendor_id, pin]));
    const byGroup = new Map((dropoffs ?? []).map((dropoff) => [dropoff.group_id, dropoff]));
    const byPickupPin = new Map((pickupPins ?? []).map((pin) => [pin.order_id, pin.pin]));
    const byDeliveryPin = new Map((deliveryPins ?? []).map((pin) => [pin.order_id, pin.pin]));
    return Response.json({
      isDemo,
      board: availableOrders.map((order) => ({ ...order, pickup: byVendor.get(order.vendor_id) ?? null })),
      active: (active ?? []).map((order) => ({
        ...order,
        pickup: byVendor.get(order.vendor_id) ?? null,
        dropoff: isDemo ? DEMO_DROPOFF : byGroup.get(order.group_id) ?? null,
        pickupPin: byPickupPin.get(order.id) ?? null,
        demoDeliveryPin: isDemo ? byDeliveryPin.get(order.id) ?? null : null,
      })),
    });
  } catch (error) { return toResponse(error); }
}

export async function POST(request: Request) {
  try {
    const user = await requireRole("driver");
    const { orderId } = Claim.parse(await request.json());
    const admin = supabaseAdmin();
    const { data: driverProfile, error: profileError } = await admin.from("driver_profiles")
      .select("is_demo").eq("user_id", user.id).single();
    if (profileError) throw profileError;
    const isDemo = driverProfile.is_demo;
    const { data, error } = await admin.rpc("claim_delivery_order", {
      p_order_id: orderId,
      p_driver_id: user.id,
    });
    if (error?.message.includes("livestock_van_required")) {
      throw new HttpError(403, "Live Stock deliveries are assigned only to the platform's dedicated logistics van.");
    }
    if (error?.message.includes("livestock_direct_delivery_only")) {
      throw new HttpError(409, "Complete your current delivery before claiming a Live Stock delivery. Live birds must travel directly to the customer.");
    }
    if (error?.message.includes("cod_unavailable")) {
      throw new HttpError(409, "Cash on Delivery is paused until your unremitted cash debt drops below R500.");
    }
    if (error?.message.includes("delivery_unavailable")) {
      throw new HttpError(409, "Another driver has claimed this delivery or it is no longer available. Refresh the board.");
    }
    if (error) throw error;
    const order = data as { id: string; status: string; delivery_fee_cents: number };
    const { error: eventError } = await admin.from("order_events").insert({ order_id: orderId, actor_id: user.id, actor_role: "driver", from_status: order.status, to_status: order.status, note: "claimed" });
    if (eventError) throw eventError;
    if (isDemo) {
      const { error: walletError } = await admin.from("driver_demo_wallet_entries").upsert({
        driver_id: user.id,
        order_id: orderId,
        amount_cents: order.delivery_fee_cents,
        status: "pending",
        memo: "Fictional demo delivery estimate; not withdrawable.",
      }, { onConflict: "driver_id,order_id", ignoreDuplicates: true });
      if (walletError) throw walletError;
    }
    if (!isDemo) await notifyOrderEvent(orderId, "driver_claimed");
    return Response.json({ order });
  } catch (error) { return toResponse(error); }
}
