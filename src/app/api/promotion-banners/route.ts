import { hasSupabaseEnv } from "@/lib/env";
import { toResponse } from "@/lib/errors";
import { serializePromotionBanner, type PromotionBannerRow } from "@/lib/marketplace-promotion-banners";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    if (!hasSupabaseEnv()) return Response.json({ error: "Promotional banners are not configured." }, { status: 503 });
    const now = new Date().toISOString();
    const { data, error } = await supabaseAdmin().from("marketplace_promotion_banners")
      .select("id,banner_mode,template_key,group_key,eyebrow,title,description,cta_label,href,image_url,image_path,sort_order,is_active,starts_at,ends_at,created_at")
      .eq("is_active", true)
      .lte("starts_at", now)
      .or(`ends_at.is.null,ends_at.gt.${now}`)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true });
    if (error) throw error;
    return Response.json({ banners: (data ?? []).map((row) => serializePromotionBanner(row as PromotionBannerRow)) }, {
      headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" },
    });
  } catch (error) {
    return toResponse(error);
  }
}
