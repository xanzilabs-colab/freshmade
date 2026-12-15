import { requireCustomer } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

export async function PATCH(_request: Request, { params }: { params: Promise<{ id: string; itemId: string }> }) {
  try {
    const user = await requireCustomer();
    const { id, itemId } = await params;
    const admin = supabaseAdmin();
    const { data: list, error: listError } = await admin.from("shop_lists")
      .select("id,status").eq("id", id).eq("owner_id", user.id).maybeSingle();
    if (listError) throw listError;
    if (!list) throw new HttpError(404, "Shop List not found.");
    if (list.status !== "draft") throw new HttpError(409, "Catalogue matches can only be changed on a draft Shop List.");
    const { data, error } = await admin.from("shop_list_items").update({
      catalogue_product_id: null,
      match_method: "customer_rejected",
      match_confidence: 0,
      image_path: null,
    }).eq("id", itemId).eq("list_id", id).select("id").maybeSingle();
    if (error) throw error;
    if (!data) throw new HttpError(404, "List item not found.");
    return Response.json({ rejected: true });
  } catch (error) {
    return toResponse(error);
  }
}
