import { z } from "zod";
import { toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Query = z.object({
  placement: z.enum(["hero_carousel", "mid_banner", "thin_strip", "sponsored_listing"]).optional(),
  categorySlug: z.string().trim().max(80).optional(),
});

export async function GET(request: Request) {
  try {
    const params = Query.parse(Object.fromEntries(new URL(request.url).searchParams));
    const admin = supabaseAdmin();
    let query = admin.from("ad_campaigns")
      .select("id,merchant_id,placement,template_type,headline,subtext,cta_label,image_url,accent_color,target_type,target_item_id,category_slug,impressions_count,clicks_count,vendors(slug,business_name,logo_path)")
      .eq("status", "active")
      .lte("starts_at", new Date().toISOString())
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: true })
      .limit(20);
    if (params.placement) query = query.eq("placement", params.placement);
    if (params.categorySlug) query = query.eq("category_slug", params.categorySlug);
    const { data, error } = await query;
    if (error) throw error;
    return Response.json({ campaigns: data ?? [] }, { headers: { "Cache-Control": "public, max-age=30, stale-while-revalidate=60" } });
  } catch (error) {
    return toResponse(error);
  }
}
