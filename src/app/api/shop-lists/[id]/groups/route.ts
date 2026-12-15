import { z } from "zod";
import { requireCustomer } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { SHOP_LIST_GROUPS } from "@/lib/shop-lists";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Input = z.object({
  groups: z.array(z.object({
    name: z.enum(SHOP_LIST_GROUPS),
    itemIds: z.array(z.string().uuid()).max(100),
    isPriority: z.boolean().default(false),
    sortOrder: z.number().int().min(0).max(20).default(0),
  })).max(SHOP_LIST_GROUPS.length),
});

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireCustomer();
    const { id } = await params;
    const { groups } = Input.parse(await request.json());
    const { data: list, error: listError } = await supabaseAdmin().from("shop_lists")
      .select("id,status").eq("id", id).eq("owner_id", user.id).maybeSingle();
    if (listError) throw listError;
    if (!list) throw new HttpError(404, "Shop List not found.");
    if (list.status !== "draft") throw new HttpError(409, "This Shop List can no longer be edited.");
    const { data, error } = await supabaseAdmin().rpc("set_shop_list_groups", {
      p_list_id: id,
      p_owner: user.id,
      p_groups: groups.map((group) => ({
        name: group.name,
        item_ids: group.itemIds,
        is_priority: group.isPriority,
        sort_order: group.sortOrder,
      })),
    });
    if (error) throw error;
    return Response.json(data);
  } catch (error) {
    return toResponse(error);
  }
}
