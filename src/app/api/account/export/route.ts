import { requireCustomer } from "@/lib/auth";
import { toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

export async function GET() {
  try {
    const user = await requireCustomer();
    const admin = supabaseAdmin();
    const [{ data: profile, error: profileError }, { data: orders, error: ordersError }, { data: addresses, error: addressesError }] = await Promise.all([
      admin.from("profiles").select("full_name,phone_e164,phone_verified,created_at").eq("id", user.id).single(),
      admin.from("orders").select("id,number,service_number,status,fulfilment,subtotal_cents,discount_cents,delivery_fee_cents,total_cents,created_at,order_items(name_snapshot,unit_price_cents,quantity,line_total_cents)")
        .eq("customer_id", user.id).order("created_at", { ascending: false }),
      admin.from("customer_address_details").select("label,lat,lng,landmark,note,is_default,created_at,typed_address_line,formatted_address,google_place_id,location_accuracy_m,location_source").eq("customer_id", user.id),
    ]);
    if (profileError) throw profileError;
    if (ordersError) throw ordersError;
    if (addressesError) throw addressesError;
    return Response.json({
      exportedAt: new Date().toISOString(),
      account: { ...profile, email: user.email ?? null },
      orders: (orders ?? []).map((order) => ({ ...order, number: order.service_number ?? String(order.number) })),
      savedAddresses: addresses ?? [],
    }, {
      headers: {
        "Content-Disposition": 'attachment; filename="fetcha-account-data.json"',
        "Cache-Control": "no-store",
      },
    });
  } catch (error) { return toResponse(error); }
}
