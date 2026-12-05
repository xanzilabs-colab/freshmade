import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Promotion = z.object({
  name: z.string().trim().min(2).max(80),
  type: z.enum(["percent", "amount", "bundle"]),
  percentOff: z.number().int().min(1).max(90).optional(),
  amountOffCents: z.number().int().min(1).max(1_000_000).optional(),
  bundlePriceCents: z.number().int().min(1).max(1_000_000).optional(),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime().nullable(),
  items: z.array(z.object({ productId: z.string().uuid(), quantity: z.number().int().min(1).max(50) })).min(1).max(20),
}).superRefine((input, ctx) => {
  const shapeValid = input.type === "percent" ? input.percentOff != null
    : input.type === "amount" ? input.amountOffCents != null : input.bundlePriceCents != null;
  if (!shapeValid) ctx.addIssue({ code: "custom", message: "Enter the value for this promotion type." });
  if (input.endsAt && new Date(input.endsAt) <= new Date(input.startsAt)) {
    ctx.addIssue({ code: "custom", path: ["endsAt"], message: "The end date must be after the start date." });
  }
  if (input.type === "bundle" && input.items.length < 2) {
    ctx.addIssue({ code: "custom", path: ["items"], message: "A bundle must include at least two items." });
  }
});

export async function GET() {
  try {
    const { vendor } = await requireVendor();
    const admin = supabaseAdmin();
    const [{ data, error }, { data: performance, error: performanceError }] = await Promise.all([
      admin.from("promotions").select("id,name,type,percent_off,amount_off_cents,bundle_price_cents,starts_at,ends_at,is_active,promotion_items(product_id,quantity,products(name,price_cents))")
        .eq("vendor_id", vendor.id).order("created_at", { ascending: false }),
      admin.rpc("vendor_promo_performance", {
        p_vendor: vendor.id,
        p_from: new Date(Date.now() - 30 * 24 * 60 * 60_000).toISOString(),
        p_to: new Date().toISOString(),
      }),
    ]);
    if (error) throw error;
    if (performanceError) throw performanceError;
    const stats = new Map((performance ?? []).map((row: { promotion_id: string; uses: number; discount_given_cents: number }) => [row.promotion_id, row]));
    const now = Date.now();
    return Response.json({ promotions: (data ?? []).map((promotion) => ({
      ...promotion,
      status: new Date(promotion.starts_at).getTime() > now ? "scheduled"
        : promotion.ends_at && new Date(promotion.ends_at).getTime() <= now ? "ended"
          : promotion.is_active ? "live" : "paused",
      performance: stats.get(promotion.id) ?? { uses: 0, discount_given_cents: 0 },
    })) });
  } catch (error) { return toResponse(error); }
}

export async function POST(request: Request) {
  try {
    const { vendor } = await requireVendor();
    const input = Promotion.parse(await request.json());
    const admin = supabaseAdmin();
    const ids = [...new Set(input.items.map((item) => item.productId))];
    if (ids.length !== input.items.length) throw new HttpError(400, "Each item can only appear once.");
    const { data: products, error: productError } = await admin.from("products").select("id,price_cents")
      .eq("vendor_id", vendor.id).in("id", ids).is("deleted_at", null);
    if (productError) throw productError;
    if (!products || products.length !== ids.length) throw new HttpError(400, "Choose items from your own menu.");
    if (input.type === "bundle") {
      const fullPrice = input.items.reduce((sum, item) => {
        const product = products.find((row) => row.id === item.productId)!;
        return sum + product.price_cents * item.quantity;
      }, 0);
      if (input.bundlePriceCents! >= fullPrice) throw new HttpError(400, "Bundle price must be lower than the regular total.");
    }

    const { data: promotion, error: createError } = await admin.from("promotions").insert({
      vendor_id: vendor.id,
      name: input.name,
      type: input.type,
      percent_off: input.type === "percent" ? input.percentOff : null,
      amount_off_cents: input.type === "amount" ? input.amountOffCents : null,
      bundle_price_cents: input.type === "bundle" ? input.bundlePriceCents : null,
      starts_at: input.startsAt,
      ends_at: input.endsAt,
    }).select("id").single();
    if (createError) throw createError;
    const { error: itemsError } = await admin.from("promotion_items").insert(input.items.map((item) => ({
      promotion_id: promotion.id,
      product_id: item.productId,
      quantity: item.quantity,
    })));
    if (itemsError) {
      const { error: rollbackError } = await admin.from("promotions").delete().eq("id", promotion.id).eq("vendor_id", vendor.id);
      if (rollbackError) console.error("Could not roll back incomplete promotion", rollbackError);
      throw itemsError;
    }
    return Response.json({ id: promotion.id }, { status: 201 });
  } catch (error) { return toResponse(error); }
}
