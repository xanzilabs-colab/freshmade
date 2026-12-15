import { requireCustomer } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { SHOP_LIST_ACTIVE_STATUSES, countActiveShopLists } from "@/lib/shop-lists";
import { toResponse } from "@/lib/errors";

export async function GET() {
  try {
    const user = await requireCustomer();
    const { data, error } = await supabaseAdmin().from("shop_lists")
      .select("status")
      .eq("owner_id", user.id)
      .in("status", [...SHOP_LIST_ACTIVE_STATUSES]);
    if (error) throw error;
    return Response.json({ activeCount: countActiveShopLists((data ?? []).map((list) => list.status)) }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    return toResponse(error);
  }
}
