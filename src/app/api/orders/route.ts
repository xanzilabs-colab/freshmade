import { requireCustomer } from "@/lib/auth";
import { toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

export async function GET() {
  try {
    const user = await requireCustomer();
    if (user.is_anonymous) return Response.json({ orders: [], accountRequired: true });
    const admin = supabaseAdmin();
    const { data, error } = await admin.from("orders")
      .select("id,number,status,fulfilment,total_cents,created_at,ready_eta,vendor_id,is_demo,vendors(business_name,slug),order_items(product_id,name_snapshot,quantity,unit_price_cents,options_snapshot)")
      .eq("customer_id", user.id).order("created_at", { ascending: false }).limit(50);
    if (error) throw error;
    const orderIds = (data ?? []).map((order) => order.id);
    const { data: reviews, error: reviewError } = orderIds.length
      ? await admin.from("shop_reviews").select("order_id").in("order_id", orderIds)
      : { data: [], error: null };
    if (reviewError) throw reviewError;
    const reviewedOrders = new Set((reviews ?? []).map((review) => review.order_id));
    return Response.json({ orders: (data ?? []).map((order) => ({ ...order, has_review: reviewedOrders.has(order.id) })) });
  } catch (error) { return toResponse(error); }
}
