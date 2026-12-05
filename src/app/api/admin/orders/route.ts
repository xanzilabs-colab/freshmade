import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { toResponse } from "@/lib/errors";

const Status = z.enum([
  "pending_payment", "awaiting_vendor", "preparing", "ready", "picked_up",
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
      .select("id,number,status,fulfilment,total_cents,created_at,vendor_id,customer_id,group_id")
      .order("created_at", { ascending: false })
      .limit(100);
    if (status) query = query.eq("status", status);
    const { data: orders, error } = await query;
    if (error) throw error;

    const vendorIds = [...new Set((orders ?? []).map((order) => order.vendor_id))];
    const customerIds = [...new Set((orders ?? []).map((order) => order.customer_id))];
    const groupIds = [...new Set((orders ?? []).map((order) => order.group_id))];
    const [vendorsResult, customersResult, groupsResult] = await Promise.all([
      vendorIds.length ? admin.from("vendors").select("id,business_name").in("id", vendorIds) : Promise.resolve({ data: [], error: null }),
      customerIds.length ? admin.from("profiles").select("id,full_name,phone_e164").in("id", customerIds) : Promise.resolve({ data: [], error: null }),
      groupIds.length ? admin.from("checkout_groups").select("id,payment_method,payment_status").in("id", groupIds) : Promise.resolve({ data: [], error: null }),
    ]);
    if (vendorsResult.error) throw vendorsResult.error;
    if (customersResult.error) throw customersResult.error;
    if (groupsResult.error) throw groupsResult.error;

    const vendors = new Map((vendorsResult.data ?? []).map((vendor) => [vendor.id, vendor]));
    const customers = new Map((customersResult.data ?? []).map((customer) => [customer.id, customer]));
    const groups = new Map((groupsResult.data ?? []).map((group) => [group.id, group]));
    return Response.json({
      orders: (orders ?? []).map((order) => ({
        ...order,
        vendor: vendors.get(order.vendor_id) ?? null,
        customer: customers.get(order.customer_id) ?? null,
        payment: groups.get(order.group_id) ?? null,
      })),
    });
  } catch (error) {
    return toResponse(error);
  }
}
