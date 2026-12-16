import { z } from "zod";
import { toResponse } from "@/lib/errors";
import { MAX_AD_CAMPAIGNS_PER_PLACEMENT } from "@/lib/ad-templates";
import { rankAdCampaignsByLocation } from "@/lib/ad-campaign-ranking";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Query = z.object({
  placement: z.enum(["hero_carousel", "mid_banner", "thin_strip", "sponsored_listing"]).optional(),
  categorySlug: z.string().trim().max(80).optional(),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
}).refine(({ lat, lng }) => (lat === undefined) === (lng === undefined), {
  message: "Latitude and longitude must be supplied together.",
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
      .limit(100);
    if (params.placement) query = query.eq("placement", params.placement);
    if (params.categorySlug) query = query.eq("category_slug", params.categorySlug);
    const { data, error } = await query;
    if (error) throw error;
    const campaigns = data ?? [];
    const origin = params.lat === undefined || params.lng === undefined
      ? null
      : { lat: params.lat, lng: params.lng };
    let pins: { vendor_id: string; lat: number; lng: number }[] = [];
    if (origin && campaigns.length) {
      const vendorIds = [...new Set(campaigns.map((campaign) => campaign.merchant_id))];
      const { data: vendorPins, error: pinError } = await admin.from("vendor_pin_v")
        .select("vendor_id,lat,lng")
        .in("vendor_id", vendorIds);
      if (pinError) throw pinError;
      pins = vendorPins ?? [];
    }
    const rankedCampaigns = rankAdCampaignsByLocation(campaigns, pins, origin);
    return Response.json({
      campaigns: rankedCampaigns.slice(0, MAX_AD_CAMPAIGNS_PER_PLACEMENT),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}
