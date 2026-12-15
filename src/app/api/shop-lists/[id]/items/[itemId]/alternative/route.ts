import { z } from "zod";
import { requireCustomer } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Input = z.object({
  approved: z.boolean(),
  priceCents: z.number().int().positive().max(2_147_483_647).optional(),
});

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string; itemId: string }> }) {
  try {
    const user = await requireCustomer();
    const { id, itemId } = await params;
    const input = Input.parse(await request.json());
    const admin = supabaseAdmin();
    const { data: list, error: listError } = await admin.from("shop_lists")
      .select("id").eq("id", id).eq("owner_id", user.id).maybeSingle();
    if (listError) throw listError;
    if (!list) throw new HttpError(404, "Shop List not found.");
    const { data, error } = await admin.rpc("decide_shop_list_alternative", {
      p_item_id: itemId,
      p_customer_id: user.id,
      p_approved: input.approved,
      p_price_cents: input.approved ? input.priceCents ?? null : null,
    });
    if (error) {
      if (error.message === "shop_list_item_not_found") throw new HttpError(404, "List item not found.");
      if (error.message === "alternative_not_requested") throw new HttpError(409, "This alternative is no longer waiting for approval.");
      if (error.message === "alternative_approval_incomplete") throw new HttpError(400, "A valid price is required to approve this alternative.");
      throw error;
    }
    return Response.json({ item: data });
  } catch (error) {
    return toResponse(error);
  }
}
