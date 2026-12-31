import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { toResponse } from "@/lib/errors";

const Status = z.enum([
  "pending_payment", "awaiting_payment_confirmation", "confirmed", "awaiting_vendor", "preparing", "ready", "picked_up",
  "out_for_delivery", "delivered", "collected", "declined", "cancelled",
  "expired", "refunded", "no_show",
]);

export async function GET(request: Request) {
  try {
    await requireRole("admin");
    const requestedStatus = new URL(request.url).searchParams.get("status");
    const status = requestedStatus && requestedStatus !== "all" ? Status.parse(requestedStatus) : null;
    const admin = supabaseAdmin();
    let query = admin.from("orders")
      .select("id,number,service_number,status,fulfilment,total_cents,created_at,vendor_id,customer_id,driver_id,group_id")
      .order("created_at", { ascending: false })
      .limit(100);
    if (status) query = query.eq("status", status);
    const { data: orders, error } = await query;
    if (error) throw error;

    const vendorIds = [...new Set((orders ?? []).map((order) => order.vendor_id))];
    const profileIds = [...new Set((orders ?? []).flatMap((order) => [order.customer_id, order.driver_id].filter((id): id is string => Boolean(id))))];
    const groupIds = [...new Set((orders ?? []).map((order) => order.group_id))];
    const orderIds = (orders ?? []).map((order) => order.id);
    const driverIds = [...new Set((orders ?? []).map((order) => order.driver_id).filter((id): id is string => Boolean(id)))];
    const [vendorsResult, profilesResult, driverProfilesResult, groupsResult, ticketsResult] = await Promise.all([
      vendorIds.length ? admin.from("vendors").select("id,business_name").in("id", vendorIds) : Promise.resolve({ data: [], error: null }),
      profileIds.length ? admin.from("profiles").select("id,full_name,phone_e164").in("id", profileIds) : Promise.resolve({ data: [], error: null }),
      driverIds.length ? admin.from("driver_profiles").select("user_id,display_name").in("user_id", driverIds) : Promise.resolve({ data: [], error: null }),
      groupIds.length ? admin.from("checkout_groups").select("id,payment_method,payment_status").in("id", groupIds) : Promise.resolve({ data: [], error: null }),
      orderIds.length ? admin.from("tickets").select("id,number,order_id,reporter_role,subject,status,created_at").in("order_id", orderIds).order("created_at", { ascending: false }) : Promise.resolve({ data: [], error: null }),
    ]);
    if (vendorsResult.error) throw vendorsResult.error;
    if (profilesResult.error) throw profilesResult.error;
    if (driverProfilesResult.error) throw driverProfilesResult.error;
    if (groupsResult.error) throw groupsResult.error;
    if (ticketsResult.error) throw ticketsResult.error;

    const vendors = new Map((vendorsResult.data ?? []).map((vendor) => [vendor.id, vendor]));
    const profiles = new Map((profilesResult.data ?? []).map((profile) => [profile.id, profile]));
    const driverProfiles = new Map((driverProfilesResult.data ?? []).map((profile) => [profile.user_id, profile]));
    const groups = new Map((groupsResult.data ?? []).map((group) => [group.id, group]));
    const ticketsByOrder = new Map<string, NonNullable<typeof ticketsResult.data>>();
    for (const ticket of ticketsResult.data ?? []) {
      if (!ticket.order_id) continue;
      ticketsByOrder.set(ticket.order_id, [...(ticketsByOrder.get(ticket.order_id) ?? []), ticket]);
    }
    return Response.json({
      orders: (orders ?? []).map((order) => ({
        ...order,
        vendor: vendors.get(order.vendor_id) ?? null,
        customer: profiles.get(order.customer_id) ?? null,
        driver: order.driver_id ? {
          ...profiles.get(order.driver_id),
          display_name: driverProfiles.get(order.driver_id)?.display_name ?? null,
        } : null,
        payment: groups.get(order.group_id) ?? null,
        supportTickets: ticketsByOrder.get(order.id) ?? [],
      })),
    });
  } catch (error) {
    return toResponse(error);
  }
}
