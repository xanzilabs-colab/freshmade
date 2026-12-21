import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { generatePromoCode, normalizePromoCode } from "@/lib/promo-code";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Target = z.object({
  vendorId: z.string().uuid(),
  scope: z.enum(["all", "categories", "items"]),
  categories: z.array(z.string().trim().min(1).max(40)).max(30).default([]),
  productIds: z.array(z.string().uuid()).max(100).default([]),
});
const Create = z.object({
  name: z.string().trim().min(2).max(80),
  type: z.enum(["percent", "amount"]),
  value: z.number().int().min(1).max(1_000_000),
  code: z.string().optional(),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime().nullable(),
  targets: z.array(Target).min(1).max(50),
}).superRefine((input, ctx) => {
  if (input.type === "percent" && input.value > 90) ctx.addIssue({ code: "custom", path: ["value"], message: "Percentage discounts cannot exceed 90%." });
  if (input.endsAt && new Date(input.endsAt) <= new Date(input.startsAt)) ctx.addIssue({ code: "custom", path: ["endsAt"], message: "End date must be after the start date." });
  for (const target of input.targets) {
    if (target.scope === "categories" && !target.categories.length) ctx.addIssue({ code: "custom", path: ["targets"], message: "Choose categories for each configured shop." });
    if (target.scope === "items" && !target.productIds.length) ctx.addIssue({ code: "custom", path: ["targets"], message: "Choose items for each configured shop." });
  }
});

export async function GET() {
  try {
    await requireRole("admin");
    const admin = supabaseAdmin();
    const [vendorsResult, campaignsResult] = await Promise.all([
      admin.from("vendors").select("id,business_name,status,products(id,name,menu_category,price_cents)")
        .in("status", ["active", "proxy_approved"]).is("products.deleted_at", null).order("business_name"),
      admin.from("discount_code_campaigns")
        .select("id,code,created_at,promotions(id,name,vendor_id,type,percent_off,amount_off_cents,starts_at,ends_at,is_active,discount_scope,vendors(business_name,slug),promotion_categories(menu_category),promotion_items(product_id,products(name)))")
        .order("created_at", { ascending: false }),
    ]);
    if (vendorsResult.error) throw vendorsResult.error;
    if (campaignsResult.error) throw campaignsResult.error;
    return Response.json({ vendors: vendorsResult.data ?? [], campaigns: campaignsResult.data ?? [] }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) { return toResponse(error); }
}

export async function POST(request: Request) {
  try {
    const actor = await requireRole("admin");
    const input = Create.parse(await request.json());
    const vendorIds = input.targets.map((target) => target.vendorId);
    if (new Set(vendorIds).size !== vendorIds.length) throw new HttpError(400, "Configure each shop only once.");
    const admin = supabaseAdmin();
    const { data: vendors, error: vendorError } = await admin.from("vendors").select("id")
      .in("id", vendorIds).in("status", ["active", "proxy_approved"]);
    if (vendorError) throw vendorError;
    if (vendors?.length !== vendorIds.length) throw new HttpError(400, "Choose active shops only.");
    const allProductIds = [...new Set(input.targets.flatMap((target) => target.productIds))];
    const { data: products, error: productsError } = await admin.from("products")
      .select("id,vendor_id,menu_category").in("vendor_id", vendorIds).is("deleted_at", null);
    if (productsError) throw productsError;
    const productById = new Map((products ?? []).map((product) => [product.id, product]));
    for (const target of input.targets) {
      const menu = (products ?? []).filter((product) => product.vendor_id === target.vendorId);
      if (target.productIds.some((id) => !productById.has(id) || productById.get(id)?.vendor_id !== target.vendorId)) {
        throw new HttpError(400, "Choose menu items from the shop they belong to.");
      }
      if (target.scope === "categories") {
        const categories = new Set(menu.map((product) => product.menu_category?.trim().toLocaleLowerCase()).filter(Boolean));
        if (target.categories.some((category) => !categories.has(category.toLocaleLowerCase()))) throw new HttpError(400, "Choose menu categories from the selected shop.");
      }
    }
    if (input.targets.some((target) => target.scope === "items") && allProductIds.length === 0) {
      throw new HttpError(400, "Choose at least one menu item.");
    }
    const code = input.code?.trim() ? normalizePromoCode(input.code) : generatePromoCode();
    const { data: campaign, error: campaignError } = await admin.from("discount_code_campaigns")
      .insert({ code, created_by: actor.id }).select("id").single();
    if (campaignError?.code === "23505") throw new HttpError(409, "That code already exists.");
    if (campaignError) throw campaignError;
    const { data: promotions, error: promotionError } = await admin.from("promotions").insert(input.targets.map((target) => ({
      vendor_id: target.vendorId,
      name: input.name,
      type: input.type,
      percent_off: input.type === "percent" ? input.value : null,
      amount_off_cents: input.type === "amount" ? input.value : null,
      starts_at: input.startsAt,
      ends_at: input.endsAt,
      discount_campaign_id: campaign.id,
      discount_scope: target.scope,
    }))).select("id,vendor_id");
    if (promotionError) {
      const { error: rollbackError } = await admin.from("discount_code_campaigns").delete().eq("id", campaign.id);
      if (rollbackError) console.error("Could not roll back incomplete discount code", rollbackError);
      throw promotionError;
    }
    const promotionByVendor = new Map((promotions ?? []).map((promotion) => [promotion.vendor_id, promotion.id]));
    const categories = input.targets.flatMap((target) => target.scope === "categories"
      ? target.categories.map((menu_category) => ({ promotion_id: promotionByVendor.get(target.vendorId)!, menu_category }))
      : []);
    const items = input.targets.flatMap((target) => target.scope === "items"
      ? target.productIds.map((product_id) => ({ promotion_id: promotionByVendor.get(target.vendorId)!, product_id, quantity: 1 }))
      : []);
    const [categoryResult, itemResult] = await Promise.all([
      categories.length ? admin.from("promotion_categories").insert(categories) : Promise.resolve({ error: null }),
      items.length ? admin.from("promotion_items").insert(items) : Promise.resolve({ error: null }),
    ]);
    if (categoryResult.error || itemResult.error) {
      const { error: rollbackError } = await admin.from("discount_code_campaigns").delete().eq("id", campaign.id);
      if (rollbackError) console.error("Could not roll back incomplete discount code", rollbackError);
      throw categoryResult.error ?? itemResult.error;
    }
    return Response.json({ id: campaign.id, code }, { status: 201 });
  } catch (error) { return toResponse(error); }
}

export async function PATCH(request: Request) {
  try {
    await requireRole("admin");
    const input = z.object({ campaignId: z.string().uuid(), isActive: z.boolean() }).parse(await request.json());
    const { data: campaign, error: campaignError } = await supabaseAdmin().from("discount_code_campaigns")
      .select("id").eq("id", input.campaignId).maybeSingle();
    if (campaignError) throw campaignError;
    if (!campaign) throw new HttpError(404, "Discount code not found.");
    const { error } = await supabaseAdmin().from("promotions")
      .update({ is_active: input.isActive }).eq("discount_campaign_id", input.campaignId);
    if (error) throw error;
    return Response.json({ saved: true });
  } catch (error) { return toResponse(error); }
}
