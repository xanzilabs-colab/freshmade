import { z } from "zod";
import { requireCustomer } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { normalizeRelation } from "@/lib/normalize-relation";
import { normalizePhone } from "@/lib/phone";

const CreateList = z.object({
  name: z.string().trim().min(1).max(60).default("My list"),
  kind: z.enum(["shopping", "stokvel", "errands"]).default("shopping"),
  budgetCents: z.number().int().min(0).max(100_000_000).nullable().default(null),
  source: z.enum(["manual", "upload", "paste"]).default("manual"),
  deliveryPhone: z.string().trim().min(7).max(32).optional(),
});

export async function GET() {
  try {
    const user = await requireCustomer();
    const { data, error } = await supabaseAdmin().from("shop_lists")
      .select("id,name,kind,status,payment_status,paid_at,budget_cents,subtotal_cents,fee_cents,total_cents,created_at,updated_at,shop_list_items(id),shop_runs(id,status,mode,claim_expires_at)")
      .eq("owner_id", user.id)
      .order("updated_at", { ascending: false });
    if (error) throw error;
    return Response.json({
      lists: (data ?? []).map((list) => ({ ...list, shop_runs: normalizeRelation(list.shop_runs) })),
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireCustomer();
    const input = CreateList.parse(await request.json());
    const deliveryPhone = input.deliveryPhone ? normalizePhone(input.deliveryPhone) : null;
    if (input.deliveryPhone && !deliveryPhone) throw new HttpError(400, "Enter a valid South African WhatsApp number.");
    const { data, error } = await supabaseAdmin().from("shop_lists").insert({
      owner_id: user.id,
      name: input.name,
      kind: input.kind,
      budget_cents: input.budgetCents,
      source: input.source,
      ...(deliveryPhone ? { delivery_phone_e164: deliveryPhone } : {}),
    }).select("id,name,kind,status,budget_cents").single();
    if (error?.code === "PGRST204" && error.message?.includes("delivery_phone_e164")) {
      throw new HttpError(503, "Custom delivery phone is unavailable until the shop-list database migration is applied. Leave the field blank to use your registered number.");
    }
    if (error) throw error;
    return Response.json({ list: data }, { status: 201 });
  } catch (error) {
    return toResponse(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await requireCustomer();
    const input = z.object({ listId: z.string().uuid() }).parse(await request.json());
    const { data, error } = await supabaseAdmin().from("shop_lists")
      .select("id,status").eq("id", input.listId).eq("owner_id", user.id).maybeSingle();
    if (error) throw error;
    if (!data) throw new HttpError(404, "Shop List not found.");
    if (data.status !== "draft") throw new HttpError(409, "Only draft Shop Lists can be deleted.");
    const { error: deleteError } = await supabaseAdmin().from("shop_lists")
      .delete().eq("id", input.listId).eq("owner_id", user.id).eq("status", "draft");
    if (deleteError) throw deleteError;
    return Response.json({ deleted: true });
  } catch (error) {
    return toResponse(error);
  }
}
