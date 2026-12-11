import { requireCustomer } from "@/lib/auth";
import { toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

export async function GET() {
  try {
    const user = await requireCustomer();
    const { data, error } = await supabaseAdmin().from("customer_favorite_vendors")
      .select("vendor_id")
      .eq("customer_id", user.id)
      .order("created_at", { ascending: false });
    if (error) throw error;
    return Response.json(
      { vendorIds: (data ?? []).map((favorite) => favorite.vendor_id) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return toResponse(error);
  }
}
