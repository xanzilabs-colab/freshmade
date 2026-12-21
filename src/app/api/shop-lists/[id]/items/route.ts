import { z } from "zod";
import { requireCustomer } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Input = z.object({
  items: z.array(z.object({
    id: z.string().uuid().optional(),
    name: z.string().trim().min(1).max(120),
    quantity: z.number().int().min(1).max(999).default(1),
    brandFirst: z.string().trim().max(80).nullable().default(null),
    brandSecond: z.string().trim().max(80).nullable().default(null),
    note: z.string().trim().max(300).nullable().default(null),
    isPriority: z.boolean().default(false),
    sortOrder: z.number().int().min(0).max(100).default(0),
    parseConfidence: z.number().min(0).max(1).nullable().default(null),
  })).max(100),
});

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireCustomer();
    const { id } = await params;
    const admin = supabaseAdmin();
    const { data: list, error: listError } = await admin.from("shop_lists")
      .select("id").eq("id", id).eq("owner_id", user.id).maybeSingle();
    if (listError) throw listError;
    if (!list) throw new HttpError(404, "Shop List not found.");
    const { data, error } = await admin.from("shop_list_items")
      .select("id,status,found_qty,found_price_cents,alternative_status,alternative_text,alternative_price_cents")
      .eq("list_id", id).order("sort_order", { ascending: true });
    if (error) throw error;
    return Response.json({ items: data ?? [] }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireCustomer();
    const { id } = await params;
    const { items } = Input.parse(await request.json());
    const { data: list, error: listError } = await supabaseAdmin().from("shop_lists")
      .select("id,status,kind").eq("id", id).eq("owner_id", user.id).maybeSingle();
    if (listError) throw listError;
    if (!list) throw new HttpError(404, "Shop List not found.");
    if (list.status !== "draft") throw new HttpError(409, "This Shop List can no longer be edited.");
    if (list.kind === "errands" && items.some((item) => item.brandFirst || item.brandSecond)) {
      throw new HttpError(400, "Errands use typed descriptions rather than catalogue brand matching.");
    }
    const payload = items.map((item) => ({
      id: item.id,
      name: item.name,
      quantity: item.quantity,
      brand_first: item.brandFirst,
      brand_second: item.brandSecond,
      note: item.note,
      is_priority: item.isPriority,
      sort_order: item.sortOrder,
      parse_confidence: item.parseConfidence,
    }));
    const { data, error } = await supabaseAdmin().rpc("replace_shop_list_items", {
      p_list_id: id,
      p_owner: user.id,
      p_items: payload,
    });
    if (error) throw error;
    return Response.json({ items: data ?? [] });
  } catch (error) {
    return toResponse(error);
  }
}
