import { z } from "zod";
import { toResponse } from "@/lib/errors";
import { demoVendorsEnabled } from "@/lib/env";
import { MAX_AD_CAMPAIGNS_PER_PLACEMENT } from "@/lib/ad-templates";
import { resolveAdCampaignTarget } from "@/lib/ad-campaign-destination";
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
      .select("id,merchant_id,placement,template_type,headline,subtext,cta_label,image_url,accent_color,target_type,target_item_id,category_slug,impressions_count,clicks_count")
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
    let visibleCampaigns = campaigns;
    if (campaigns.length) {
      const vendorIds = [...new Set(campaigns.map((campaign) => campaign.merchant_id))];
      const targetItemIds = [...new Set(campaigns.flatMap((campaign) => (
        campaign.target_type === "menu_item" && campaign.target_item_id ? [campaign.target_item_id] : []
      )))];
      let vendorQuery = admin.from("vendors")
        .select("id,slug,business_name,logo_path,compliance_documents_due_at")
        .in("id", vendorIds)
        .in("status", ["active", "proxy_approved"])
        .eq("is_store_active", true);
      if (!demoVendorsEnabled()) vendorQuery = vendorQuery.eq("is_demo", false);
      const [{ data: vendors, error: vendorError }, { data: products, error: productError }] = await Promise.all([
        vendorQuery,
        targetItemIds.length
          ? admin.from("products").select("id,vendor_id").in("id", targetItemIds).is("deleted_at", null)
          : Promise.resolve({ data: [], error: null }),
      ]);
      if (vendorError) throw vendorError;
      if (productError) throw productError;
      const vendorsById = new Map((vendors ?? []).map((vendor) => [vendor.id, vendor]));
      const productVendorById = new Map((products ?? []).map((product) => [product.id, product.vendor_id]));
      visibleCampaigns = campaigns.flatMap((campaign) => {
        const vendor = vendorsById.get(campaign.merchant_id);
        if (!vendor || (vendor.compliance_documents_due_at && Date.parse(vendor.compliance_documents_due_at) <= Date.now())) return [];
        return [{
          ...campaign,
          ...resolveAdCampaignTarget(campaign, productVendorById),
          vendors: { slug: vendor.slug, business_name: vendor.business_name, logo_path: vendor.logo_path },
        }];
      });
    }
    const origin = params.lat === undefined || params.lng === undefined
      ? null
      : { lat: params.lat, lng: params.lng };
    let pins: { vendor_id: string; lat: number; lng: number }[] = [];
    if (origin && visibleCampaigns.length) {
      const vendorIds = [...new Set(visibleCampaigns.map((campaign) => campaign.merchant_id))];
      const { data: vendorPins, error: pinError } = await admin.from("vendor_pin_v")
        .select("vendor_id,lat,lng")
        .in("vendor_id", vendorIds);
      if (pinError) throw pinError;
      pins = vendorPins ?? [];
    }
    const rankedCampaigns = rankAdCampaignsByLocation(visibleCampaigns, pins, origin);
    return Response.json({
      campaigns: rankedCampaigns.slice(0, MAX_AD_CAMPAIGNS_PER_PLACEMENT),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}
