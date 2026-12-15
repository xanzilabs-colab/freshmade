import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Input = z.object({
  partnerId: z.string().uuid(),
  catalogueProductId: z.string().uuid(),
  partnerSku: z.string().trim().max(100).nullable().default(null),
  barcode: z.string().trim().max(80).nullable().default(null),
  priceCents: z.number().int().positive().max(2_147_483_647),
  stockQty: z.number().int().min(0).nullable().default(null),
  isAvailable: z.boolean().default(true),
});

export async function POST(request: Request) {
  try {
    await requireRole("admin");
    const input = Input.parse(await request.json());
    const { data, error } = await supabaseAdmin().from("shop_catalogue_partner_products").upsert({
      partner_id: input.partnerId,
      catalogue_product_id: input.catalogueProductId,
      partner_sku: input.partnerSku,
      barcode: input.barcode,
      price_cents: input.priceCents,
      stock_qty: input.stockQty,
      is_available: input.isAvailable,
    }, { onConflict: "partner_id,catalogue_product_id" }).select("id,partner_id,catalogue_product_id,price_cents").single();
    if (error?.code === "23505") throw new HttpError(409, "That barcode is already used by this partner.");
    if (error) throw error;
    return Response.json({ product: data });
  } catch (error) {
    return toResponse(error);
  }
}
