import { requireCustomer } from "@/lib/auth";
import { toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

export async function GET() {
  try {
    const user = await requireCustomer();
    if (user.is_anonymous) return Response.json({ orders: [], accountRequired: true });
    const { data, error } = await supabaseAdmin().from("orders")
      .select("id,number,status,fulfilment,total_cents,created_at,ready_eta,vendor_id,vendors(business_name,slug),order_items(product_id,name_snapshot,quantity,unit_price_cents,options_snapshot)")
      .eq("customer_id", user.id).order("created_at", { ascending: false }).limit(50);
    if (error) throw error;
    return Response.json({ orders: data ?? [] });
  } catch (error) { return toResponse(error); }
}
