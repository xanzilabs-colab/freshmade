import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const DateValue = z.string().datetime();

export async function GET(request: Request) {
  try {
    const { vendor } = await requireVendor();
    const url = new URL(request.url);
    const now = new Date();
    const defaultFrom = new Date(now.getTime() - 7 * 24 * 60 * 60_000);
    const from = DateValue.parse(url.searchParams.get("from") ?? defaultFrom.toISOString());
    const to = DateValue.parse(url.searchParams.get("to") ?? now.toISOString());
    const fromDate = new Date(from);
    const toDate = new Date(to);
    if (fromDate >= toDate) throw new HttpError(400, "The start date must be before the end date.");
    if (toDate.getTime() - fromDate.getTime() > 366 * 24 * 60 * 60_000) throw new HttpError(400, "Choose a range of one year or less.");

    const admin = supabaseAdmin();
    const [{ data: days, error: daysError }, { data: hours, error: hoursError }, { data: topItems, error: itemsError }, { data: promotions, error: promotionsError }, { data: orders, error: ordersError }, { data: products, error: productsError }] = await Promise.all([
      admin.rpc("vendor_sales_by_day", { p_vendor: vendor.id, p_from: from, p_to: to }),
      admin.rpc("vendor_sales_by_hour", { p_vendor: vendor.id, p_from: from, p_to: to }),
      admin.rpc("vendor_top_items", { p_vendor: vendor.id, p_from: from, p_to: to }),
      admin.rpc("vendor_promo_performance", { p_vendor: vendor.id, p_from: from, p_to: to }),
      admin.from("orders").select("id,customer_id,total_cents").eq("vendor_id", vendor.id).in("status", ["delivered", "collected"]).gte("created_at", from).lt("created_at", to),
      admin.from("products").select("id,name").eq("vendor_id", vendor.id).is("deleted_at", null),
    ]);
    const errors = [daysError, hoursError, itemsError, promotionsError, ordersError, productsError].filter(Boolean);
    if (errors.length) throw errors[0];
    const customerOrders = new Map<string, number>();
    for (const order of orders ?? []) customerOrders.set(order.customer_id, (customerOrders.get(order.customer_id) ?? 0) + 1);
    const soldIds = new Set((topItems ?? []).map((item: { product_id: string }) => item.product_id));
    const total = (orders ?? []).reduce((sum, order) => sum + order.total_cents, 0);
    return Response.json({
      from,
      to,
      days: days ?? [],
      hours: hours ?? [],
      topItems: topItems ?? [],
      slowItems: (products ?? []).filter((product) => !soldIds.has(product.id)),
      promotions: promotions ?? [],
      averages: {
        orderCents: orders?.length ? Math.round(total / orders.length) : 0,
        completedOrders: orders?.length ?? 0,
        repeatCustomers: [...customerOrders.values()].filter((count) => count > 1).length,
      },
    });
  } catch (error) { return toResponse(error); }
}
