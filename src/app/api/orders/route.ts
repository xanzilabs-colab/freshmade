import { requireCustomer } from "@/lib/auth";
import { toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

export async function GET() {
  try {
    const user = await requireCustomer();
    const { data, error } = await supabaseAdmin().from("orders")
      .select("id,number,status,fulfilment,total_cents,created_at,ready_eta,vendors(business_name)")
      .eq("customer_id", user.id).order("created_at", { ascending: false }).limit(50);
    if (error) throw error;
    return Response.json({ orders: data ?? [] });
  } catch (error) { return toResponse(error); }
}
