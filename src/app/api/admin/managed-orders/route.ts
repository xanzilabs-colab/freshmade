import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { transitionOrder } from "@/lib/orders";
import { oneRelation } from "@/lib/supabase/relations";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Action = z.object({
  orderId: z.string().uuid(),
  action: z.enum(["accept", "decline", "ready", "collected", "no_show"]),
  prepMinutes: z.number().int().min(0).max(240).optional(),
  pin: z.string().max(20).optional(),
});

export async function GET() {
  try {
    await requireRole("admin");
    const admin = supabaseAdmin();
    const { data: vendors, error: vendorsError } = await admin.from("vendors")
      .select("id,business_name,default_prep_minutes").eq("platform_managed", true);
    if (vendorsError) throw vendorsError;
    const vendorIds = (vendors ?? []).map((vendor) => vendor.id);
    if (!vendorIds.length) return Response.json({ orders: [] }, { headers: { "Cache-Control": "no-store" } });

    const { data: orders, error: ordersError } = await admin.from("orders")
      .select("id,number,service_number,status,fulfilment,total_cents,group_id,payment_method,payment_option,payment_status,amount_received,created_at,delivered_at,ready_eta,ready_at,prep_minutes,is_immediate,vendor_id,customer_id,driver_id,checkout_groups(contact_name,contact_phone_e164,payment_method,payment_status,service_number),order_items(name_snapshot,quantity,line_total_cents,options_snapshot)")
      .in("vendor_id", vendorIds).order("created_at", { ascending: false }).limit(1_000);
    if (ordersError) throw ordersError;

    const rows = orders ?? [];
    const profileIds = [...new Set(rows.flatMap((order) => [order.customer_id, order.driver_id].filter((id): id is string => Boolean(id))))];
    const groupIds = [...new Set(rows.map((order) => order.group_id))];
    const readyIds = rows.filter((order) => order.status === "ready").map((order) => order.id);
    const [profilesResult, driverProfilesResult, dropoffsResult, pinsResult] = await Promise.all([
      profileIds.length
        ? admin.from("profiles").select("id,full_name,phone_e164").in("id", profileIds)
        : Promise.resolve({ data: [], error: null }),
      profileIds.length
        ? admin.from("driver_profiles").select("user_id,display_name").in("user_id", profileIds)
        : Promise.resolve({ data: [], error: null }),
      groupIds.length
        ? admin.from("group_dropoff_v").select("group_id,lat,lng,delivery_landmark,delivery_note").in("group_id", groupIds)
        : Promise.resolve({ data: [], error: null }),
      readyIds.length
        ? admin.from("order_pins").select("order_id,kind,pin").in("order_id", readyIds)
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (profilesResult.error) throw profilesResult.error;
    if (driverProfilesResult.error) throw driverProfilesResult.error;
    if (dropoffsResult.error) throw dropoffsResult.error;
    if (pinsResult.error) throw pinsResult.error;

    const vendorById = new Map((vendors ?? []).map((vendor) => [vendor.id, vendor]));
    const profileById = new Map((profilesResult.data ?? []).map((profile) => [profile.id, profile]));
    const driverById = new Map((driverProfilesResult.data ?? []).map((driver) => [driver.user_id, driver]));
    const dropoffByGroup = new Map((dropoffsResult.data ?? []).map((dropoff) => [dropoff.group_id, dropoff]));
    const pinByOrder = new Map((pinsResult.data ?? []).map((pin) => [`${pin.order_id}:${pin.kind}`, pin.pin]));
    return Response.json({
      orders: rows.map((order) => {
        const group = oneRelation(order.checkout_groups);
        const vendor = vendorById.get(order.vendor_id);
        const driverProfile = order.driver_id ? driverById.get(order.driver_id) : null;
        return {
          ...order,
          vendor: vendor ?? null,
          customer: profileById.get(order.customer_id) ?? null,
          driver: order.driver_id ? {
            ...profileById.get(order.driver_id),
            display_name: driverProfile?.display_name ?? null,
          } : null,
          checkout: group,
          dropoff: dropoffByGroup.get(order.group_id) ?? null,
          handoverPin: pinByOrder.get(`${order.id}:${order.fulfilment === "delivery" ? "pickup" : "customer"}`) ?? null,
          default_prep_minutes: vendor?.default_prep_minutes ?? 20,
        };
      }),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return toResponse(error); }
}

export async function POST(request: Request) {
  try {
    const user = await requireRole("admin");
    const input = Action.parse(await request.json());
    const admin = supabaseAdmin();
    const { data: current, error } = await admin.from("orders")
      .select("id,status,is_immediate,prep_minutes,vendor_id").eq("id", input.orderId).maybeSingle();
    if (error) throw error;
    if (!current) throw new HttpError(404, "Order not found.");
    const { data: vendor, error: vendorError } = await admin.from("vendors")
      .select("platform_managed,default_prep_minutes").eq("id", current.vendor_id).maybeSingle();
    if (vendorError) throw vendorError;
    if (!vendor?.platform_managed) throw new HttpError(403, "This shop is not managed by the platform.");

    const to = input.action === "accept"
      ? current.is_immediate ? "ready" : "preparing"
      : input.action === "decline" ? "declined"
        : input.action === "ready" ? "ready"
          : input.action === "collected" ? "collected" : "no_show";
    const order = await transitionOrder({
      orderId: input.orderId,
      to,
      actor: { role: "admin", userId: user.id },
      ...(input.action === "accept" && !current.is_immediate
        ? { prepMinutes: input.prepMinutes ?? current.prep_minutes ?? vendor.default_prep_minutes }
        : {}),
      ...(input.pin ? { pin: input.pin } : {}),
      ...(input.action === "decline" ? { note: "Declined by admin" } : {}),
    });
    return Response.json({ order });
  } catch (error) { return toResponse(error); }
}
