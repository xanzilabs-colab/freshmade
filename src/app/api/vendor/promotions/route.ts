import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { generatePromoCode, normalizePromoCode } from "@/lib/promo-code";
import { oneRelation } from "@/lib/supabase/relations";

const Promotion = z.object({
  name: z.string().trim().min(2).max(80),
  type: z.enum(["percent", "amount", "bundle"]),
  isDiscountCode: z.boolean().default(false),
  discountCode: z.string().optional(),
  scope: z.enum(["all", "categories", "items"]).default("items"),
  categories: z.array(z.string().trim().min(1).max(40)).max(30).default([]),
  percentOff: z.number().int().min(1).max(90).optional(),
  amountOffCents: z.number().int().min(1).max(1_000_000).optional(),
  bundlePriceCents: z.number().int().min(1).max(1_000_000).optional(),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime().nullable(),
  items: z.array(z.object({ productId: z.string().uuid(), quantity: z.number().int().min(1).max(50) })).max(100).default([]),
}).superRefine((input, ctx) => {
  const shapeValid = input.type === "percent" ? input.percentOff != null
    : input.type === "amount" ? input.amountOffCents != null : input.bundlePriceCents != null;
  if (!shapeValid) ctx.addIssue({ code: "custom", message: "Enter the value for this promotion type." });
  if (input.isDiscountCode && input.type === "bundle") ctx.addIssue({ code: "custom", message: "Discount codes support percentage-off or rand-off discounts." });
  if (!input.isDiscountCode && input.items.length === 0) ctx.addIssue({ code: "custom", path: ["items"], message: "Choose at least one menu item." });
  if (input.isDiscountCode && input.scope === "categories" && input.categories.length === 0) {
    ctx.addIssue({ code: "custom", path: ["categories"], message: "Choose at least one menu category." });
  }
  if (input.isDiscountCode && input.scope === "items" && input.items.length === 0) {
    ctx.addIssue({ code: "custom", path: ["items"], message: "Choose at least one menu item." });
  }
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
      admin.from("promotions").select("id,name,type,percent_off,amount_off_cents,bundle_price_cents,starts_at,ends_at,is_active,discount_scope,promotion_items(product_id,quantity,products(name,price_cents)),promotion_categories(menu_category),discount_code_campaigns(code)")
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
    return Response.json({ vendorSlug: vendor.slug, promotions: (data ?? []).map((promotion) => ({
      ...promotion,
      discount_code: oneRelation(promotion.discount_code_campaigns)?.code ?? null,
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
    const { data: products, error: productError } = await admin.from("products").select("id,price_cents,menu_category")
      .eq("vendor_id", vendor.id).in("id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]).is("deleted_at", null);
    if (productError) throw productError;
    if (!products || products.length !== ids.length) throw new HttpError(400, "Choose items from your own menu.");
    if (input.isDiscountCode) {
      const availableCategories = new Set(products.map((product) => product.menu_category?.trim().toLocaleLowerCase()).filter(Boolean));
      const requestedCategories = input.categories.map((category) => category.toLocaleLowerCase());
      if (input.scope === "categories" && requestedCategories.some((category) => !availableCategories.has(category))) {
        const { data: allProducts, error: categoriesError } = await admin.from("products").select("menu_category")
          .eq("vendor_id", vendor.id).is("deleted_at", null);
        if (categoriesError) throw categoriesError;
        const categories = new Set((allProducts ?? []).map((product) => product.menu_category?.trim().toLocaleLowerCase()).filter(Boolean));
        if (requestedCategories.some((category) => !categories.has(category))) throw new HttpError(400, "Choose categories from your menu.");
      }
    }
    if (input.type === "bundle") {
      const fullPrice = input.items.reduce((sum, item) => {
        const product = products.find((row) => row.id === item.productId)!;
        return sum + product.price_cents * item.quantity;
      }, 0);
      if (input.bundlePriceCents! >= fullPrice) throw new HttpError(400, "Bundle price must be lower than the regular total.");
    }

    const code = input.isDiscountCode
      ? input.discountCode?.trim() ? normalizePromoCode(input.discountCode) : generatePromoCode()
      : null;
    let campaignId: string | null = null;
    if (code) {
      const { data: campaign, error: campaignError } = await admin.from("discount_code_campaigns")
        .insert({ code, created_by: vendor.owner_id }).select("id").single();
      if (campaignError?.code === "23505") throw new HttpError(409, "That code already exists.");
      if (campaignError) throw campaignError;
      campaignId = campaign.id;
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
      discount_campaign_id: campaignId,
      discount_scope: input.isDiscountCode ? input.scope : "items",
    }).select("id").single();
    if (createError) {
      if (campaignId) {
        const { error: rollbackError } = await admin.from("discount_code_campaigns").delete().eq("id", campaignId);
        if (rollbackError) console.error("Could not roll back incomplete discount code", rollbackError);
      }
      throw createError;
    }
    let childError: Error | null = null;
    if (input.isDiscountCode && input.scope === "categories") {
      const { error } = await admin.from("promotion_categories")
        .insert(input.categories.map((menu_category) => ({ promotion_id: promotion.id, menu_category })));
      childError = error;
    } else if (input.items.length) {
      const { error } = await admin.from("promotion_items").insert(input.items.map((item) => ({
          promotion_id: promotion.id,
          product_id: item.productId,
          quantity: item.quantity,
        })));
      childError = error;
    }
    if (childError) {
      const { error: rollbackError } = campaignId
        ? await admin.from("discount_code_campaigns").delete().eq("id", campaignId)
        : await admin.from("promotions").delete().eq("id", promotion.id).eq("vendor_id", vendor.id);
      if (rollbackError) console.error("Could not roll back incomplete promotion", rollbackError);
      throw childError;
    }
    return Response.json({ id: promotion.id, code }, { status: 201 });
  } catch (error) { return toResponse(error); }
}
