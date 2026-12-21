import "server-only";
import { HttpError } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import type { DiscountCodePromo } from "@/lib/pricing";
import { oneRelation } from "@/lib/supabase/relations";

type ProductTarget = { id: string; vendor_id: string; menu_category: string | null };

type DiscountCodeRow = {
  id: string;
  vendor_id: string;
  name: string;
  type: "percent" | "amount";
  percent_off: number | null;
  amount_off_cents: number | null;
  discount_scope: "all" | "categories" | "items";
  promotion_categories: { menu_category: string }[] | null;
  promotion_items: { product_id: string }[] | null;
};

function promoForProducts(row: DiscountCodeRow, code: string, products: ProductTarget[]): DiscountCodePromo {
  const categories = new Set((row.promotion_categories ?? []).map((item) => item.menu_category.toLocaleLowerCase()));
  const itemIds = new Set((row.promotion_items ?? []).map((item) => item.product_id));
  const eligible = products.filter((product) => {
    if (product.vendor_id !== row.vendor_id) return false;
    if (row.discount_scope === "all") return true;
    if (row.discount_scope === "items") return itemIds.has(product.id);
    return Boolean(product.menu_category && categories.has(product.menu_category.toLocaleLowerCase()));
  });
  return {
    id: row.id,
    type: row.type,
    percent_off: row.percent_off,
    amount_off_cents: row.amount_off_cents,
    bundle_price_cents: null,
    items: eligible.map((product) => ({ product_id: product.id, quantity: 1 })),
    discountCode: code,
  };
}


export async function getDiscountCodePromotions(code: string, vendorIds: string[], products: ProductTarget[], customerId?: string) {
  if (!vendorIds.length) return [];
  const admin = supabaseAdmin();
  const normalizedCode = code.trim().toUpperCase();
  const { data: campaign, error: campaignError } = await admin.from("discount_code_campaigns")
    .select("id,code").eq("code", normalizedCode).maybeSingle();
  if (campaignError) throw campaignError;
  if (!campaign) return [];
  if (customerId) {
    const { data: redemption, error: redemptionError } = await admin.from("discount_code_redemptions")
      .select("code_id").eq("code_id", campaign.id).eq("customer_id", customerId).maybeSingle();
    if (redemptionError) throw redemptionError;
    if (redemption) throw new HttpError(400, "You've already used this code.", "discount_code_used");
  }
  const now = new Date().toISOString();
  const { data, error } = await admin.from("promotions")
    .select("id,vendor_id,name,type,percent_off,amount_off_cents,discount_scope,promotion_categories(menu_category),promotion_items(product_id)")
    .eq("discount_campaign_id", campaign.id)
    .in("vendor_id", vendorIds)
    .eq("is_active", true)
    .lte("starts_at", now)
    .or(`ends_at.is.null,ends_at.gt.${now}`);
  if (error) throw error;
  return ((data ?? []) as unknown as DiscountCodeRow[]).map((row) => promoForProducts(row, campaign.code, products));
}

export async function getActiveDiscountCodePromotions(vendorIds: string[], admin = supabaseAdmin()) {
  if (!vendorIds.length) return [];
  const now = new Date().toISOString();
  const { data, error } = await admin.from("promotions")
    .select("id,vendor_id,name,type,percent_off,amount_off_cents,discount_scope,discount_code_campaigns!inner(code),promotion_categories(menu_category),promotion_items(product_id)")
    .in("vendor_id", vendorIds)
    .not("discount_campaign_id", "is", null)
    .eq("is_active", true)
    .lte("starts_at", now)
    .or(`ends_at.is.null,ends_at.gt.${now}`);
  if (error) throw error;
  const rows = (data ?? []) as unknown as (DiscountCodeRow & { discount_code_campaigns: { code: string } | { code: string }[] })[];
  const { data: products, error: productsError } = await admin.from("products")
    .select("id,vendor_id,menu_category").in("vendor_id", vendorIds).is("deleted_at", null);
  if (productsError) throw productsError;
  const targets = (products ?? []) as ProductTarget[];
  return rows.map((row) => {
    const campaign = oneRelation(row.discount_code_campaigns);
    if (!campaign) throw new Error("Discount code campaign is missing.");
    const promo = promoForProducts(row, campaign.code, targets);
    return {
      id: promo.id,
      vendorId: row.vendor_id,
      name: row.name,
      code: campaign.code,
      type: promo.type,
      percentOff: promo.percent_off,
      amountOffCents: promo.amount_off_cents,
      productIds: promo.items.map((item) => item.product_id),
      label: `${campaign.code} · ${promo.type === "percent" ? `${promo.percent_off}% off` : `R${((promo.amount_off_cents ?? 0) / 100).toFixed(2)} off`}`,
    };
  }).filter((promotion) => promotion.productIds.length > 0);
}
