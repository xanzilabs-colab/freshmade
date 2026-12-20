import { supabaseAdmin } from "@/lib/supabase/admin";

export type ActiveVendorPromotion = {
  id: string;
  vendorId: string;
  name: string;
  type: "percent" | "amount" | "bundle";
  percentOff: number | null;
  amountOffCents: number | null;
  productIds: string[];
};

export async function getActiveVendorPromotions(
  vendorIds: string[],
  admin = supabaseAdmin(),
): Promise<ActiveVendorPromotion[]> {
  if (!vendorIds.length) return [];

  const now = new Date().toISOString();
  const { data, error } = await admin.from("promotions")
    .select("id,vendor_id,name,type,percent_off,amount_off_cents,promotion_items(product_id)")
    .in("vendor_id", vendorIds)
    .is("discount_campaign_id", null)
    .eq("is_active", true)
    .lte("starts_at", now)
    .or(`ends_at.is.null,ends_at.gt.${now}`)
    .order("starts_at", { ascending: false });

  if (error) throw error;
  return (data ?? []).map((promotion) => ({
    id: promotion.id,
    vendorId: promotion.vendor_id,
    name: promotion.name,
    type: promotion.type,
    percentOff: promotion.percent_off,
    amountOffCents: promotion.amount_off_cents,
    productIds: (promotion.promotion_items ?? []).map((item) => item.product_id),
  }));
}

export function promotionValueLabel(promotion: ActiveVendorPromotion): string {
  if (promotion.type === "percent" && promotion.percentOff != null) return `${promotion.percentOff}% off`;
  if (promotion.type === "amount" && promotion.amountOffCents != null) return `R${(promotion.amountOffCents / 100).toFixed(2)} off`;
  return "Bundle offer";
}
