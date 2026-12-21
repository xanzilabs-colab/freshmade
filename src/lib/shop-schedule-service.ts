import "server-only";
import { estimateShopSchedule, type ShopQueueOrder, type ShopVendorHours } from "@/lib/shop-scheduling";
import { supabaseAdmin } from "@/lib/supabase/admin";

export async function estimateShopOrderSchedule(vendorIds: readonly string[], now = new Date()) {
  const ids = [...new Set(vendorIds)];
  if (!ids.length) return null;

  const admin = supabaseAdmin();
  const [{ data: vendors, error: vendorError }, { data: hours, error: hoursError }, { data: orders, error: ordersError }] = await Promise.all([
    admin.from("vendors").select("id,default_prep_minutes").in("id", ids),
    admin.from("vendor_hours").select("vendor_id,dow,open_time,close_time").in("vendor_id", ids),
    admin.from("orders")
      .select("vendor_id,status,prep_minutes,ready_eta,awaiting_since,created_at,scheduled_release_at")
      .in("vendor_id", ids).in("status", ["confirmed", "awaiting_vendor", "preparing", "scheduled"]),
  ]);
  if (vendorError) throw vendorError;
  if (hoursError) throw hoursError;
  if (ordersError) throw ordersError;
  if (!vendors || vendors.length !== ids.length) return null;

  const hoursByVendor = new Map<string, ShopVendorHours[]>();
  for (const row of hours ?? []) {
    const vendorHours = hoursByVendor.get(row.vendor_id) ?? [];
    vendorHours.push({ dow: row.dow, open_time: row.open_time, close_time: row.close_time });
    hoursByVendor.set(row.vendor_id, vendorHours);
  }
  const ordersByVendor = new Map<string, ShopQueueOrder[]>();
  for (const row of orders ?? []) {
    const vendorOrders = ordersByVendor.get(row.vendor_id) ?? [];
    vendorOrders.push({
      status: row.status,
      prep_minutes: row.prep_minutes,
      ready_eta: row.ready_eta,
      awaiting_since: row.awaiting_since,
      created_at: row.created_at,
      scheduled_release_at: row.scheduled_release_at,
    });
    ordersByVendor.set(row.vendor_id, vendorOrders);
  }

  const estimates = vendors.map((vendor) => estimateShopSchedule(
    now,
    hoursByVendor.get(vendor.id) ?? [],
    ordersByVendor.get(vendor.id) ?? [],
    vendor.default_prep_minutes ?? 20,
  ));
  if (estimates.some((estimate) => !estimate)) return null;
  return {
    releaseAt: new Date(Math.max(...estimates.map((estimate) => estimate!.releaseAt.getTime()))),
    deliveryAt: new Date(Math.max(...estimates.map((estimate) => estimate!.deliveryAt.getTime()))),
  };
}
