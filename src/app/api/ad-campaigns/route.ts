import { z } from "zod";
import { toResponse } from "@/lib/errors";
import { demoVendorsEnabled } from "@/lib/env";
import { MAX_AD_CAMPAIGNS_PER_PLACEMENT } from "@/lib/ad-templates";
import { resolveAdCampaignTarget } from "@/lib/ad-campaign-destination";
import { rankAdCampaignsByLocation } from "@/lib/ad-campaign-ranking";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { catalogImageUrl } from "@/lib/catalog-images";

const Query = z.object({
  placement: z.enum(["hero_carousel", "mid_banner", "thin_strip", "sponsored_listing", "featured_partner_spotlight"]).optional(),
  categorySlug: z.string().trim().max(80).optional(),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
}).refine(({ lat, lng }) => (lat === undefined) === (lng === undefined), {
  message: "Latitude and longitude must be supplied together.",
});

export async function GET(request: Request) {
  try {
    const params = Query.parse(Object.fromEntries(new URL(request.url).searchParams));
    const cacheHeaders = params.placement === "hero_carousel"
      ? { "Cache-Control": "no-store" }
      : { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" };
    const admin = supabaseAdmin();
    const { data: placementConfig, error: placementConfigError } = params.placement
      ? await admin.from("campaign_placements")
        .select("is_enabled,max_advertisers,rotation_seconds")
        .eq("booking_tab", "campaigns")
        .eq("placement_type", params.placement)
        .maybeSingle()
      : { data: null, error: null };
    if (placementConfigError) throw placementConfigError;
    if (params.placement && !placementConfig?.is_enabled) {
      return Response.json({ campaigns: [], rotationSeconds: 0 }, {
        headers: cacheHeaders,
      });
    }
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
        .select("id,slug,business_name,logo_path,cover_path,compliance_documents_due_at")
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
      const vendorOpenStates = await Promise.all((vendors ?? []).map(async (vendor) => {
        const [{ data: isOpen, error: openError }, { data: nextOpenAt, error: nextOpenError }] = await Promise.all([
          admin.rpc("vendor_is_open_now", { p_vendor: vendor.id }),
          admin.rpc("vendor_next_open_at", { p_vendor: vendor.id }),
        ]);
        if (openError) throw openError;
        if (nextOpenError) throw nextOpenError;
        return [vendor.id, { isOpen: isOpen === true, nextOpenAt }] as const;
      }));
      const vendorsById = new Map((vendors ?? []).map((vendor) => [vendor.id, vendor]));
      const openByVendorId = new Map(vendorOpenStates);
      const productVendorById = new Map((products ?? []).map((product) => [product.id, product.vendor_id]));
      const partnerProducts = params.placement === "featured_partner_spotlight"
        ? await admin.from("products").select("id,vendor_id,name,price_cents,sort_order,product_images(path,sort_order)")
          .in("vendor_id", vendorIds).eq("is_available", true).is("deleted_at", null).order("sort_order").limit(300)
        : { data: [], error: null };
      if (partnerProducts.error) throw partnerProducts.error;
      const partnerProductRows = partnerProducts.data ?? [];
      const partnerPopularity = new Map<string, number>();
      if (partnerProductRows.length) {
        const { data: popularity, error: popularityError } = await admin.rpc("market_popular_products", {
          p_product_ids: partnerProductRows.map((product) => product.id),
        });
        if (popularityError) throw popularityError;
        for (const product of popularity ?? []) partnerPopularity.set(product.product_id, Number(product.order_count));
      }
      const partnerItemsByVendor = new Map<string, { id: string; name: string; price_cents: number; image: string | null }[]>();
      for (const product of partnerProductRows) {
        const imagePath = [...(product.product_images ?? [])].sort((a, b) => a.sort_order - b.sort_order)[0]?.path ?? null;
        const items = partnerItemsByVendor.get(product.vendor_id) ?? [];
        items.push({
          id: product.id,
          name: product.name,
          price_cents: product.price_cents,
          image: catalogImageUrl(imagePath, (path) => admin.storage.from("product-images").getPublicUrl(path).data.publicUrl),
        });
        partnerItemsByVendor.set(product.vendor_id, items);
      }
      for (const items of partnerItemsByVendor.values()) {
        items.sort((a, b) => (partnerPopularity.get(b.id) ?? 0) - (partnerPopularity.get(a.id) ?? 0));
      }
      visibleCampaigns = campaigns.flatMap((campaign) => {
        const vendor = vendorsById.get(campaign.merchant_id);
        if (!vendor || (vendor.compliance_documents_due_at && Date.parse(vendor.compliance_documents_due_at) <= Date.now())) return [];
        return [{
          ...campaign,
          ...resolveAdCampaignTarget(campaign, productVendorById),
          vendors: {
            slug: vendor.slug,
            business_name: vendor.business_name,
            logo_path: vendor.logo_path,
            is_open: openByVendorId.get(vendor.id)?.isOpen ?? false,
            next_open_at: openByVendorId.get(vendor.id)?.nextOpenAt ?? null,
            cover: catalogImageUrl(vendor.cover_path, (path) => admin.storage.from("vendor-media").getPublicUrl(path).data.publicUrl),
            top_items: (partnerItemsByVendor.get(vendor.id) ?? []).slice(0, 4),
          },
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
    const campaignsWithDailyCapacity = rankedCampaigns.length
      ? await admin.rpc("eligible_ad_campaign_ids", { p_campaign_ids: rankedCampaigns.map((campaign) => campaign.id) })
      : { data: [], error: null };
    if (campaignsWithDailyCapacity.error) throw campaignsWithDailyCapacity.error;
    const eligibleRows = (campaignsWithDailyCapacity.data ?? []) as { campaign_id: string }[];
    const eligibleIds = new Set(eligibleRows.map((row) => row.campaign_id));
    return Response.json({
      campaigns: rankedCampaigns
        .filter((campaign) => eligibleIds.has(campaign.id))
        .slice(0, Math.min(MAX_AD_CAMPAIGNS_PER_PLACEMENT, placementConfig?.max_advertisers ?? MAX_AD_CAMPAIGNS_PER_PLACEMENT)),
      rotationSeconds: placementConfig?.rotation_seconds ?? 5,
    }, { headers: cacheHeaders });
  } catch (error) {
    return toResponse(error);
  }
}
