import { haversineM, type LatLng } from "@/lib/geo";
import { MAX_AD_CAMPAIGNS_PER_PLACEMENT } from "@/lib/ad-templates";

type CampaignVendor = { merchant_id: string };
type VendorPin = { vendor_id: string; lat: number; lng: number };

export function rankAdCampaignsByLocation<T extends CampaignVendor>(
  campaigns: readonly T[],
  vendorPins: readonly VendorPin[],
  origin: LatLng | null,
) {
  if (!origin) return campaigns.slice(0, MAX_AD_CAMPAIGNS_PER_PLACEMENT);

  const pinByVendor = new Map(vendorPins.map((pin) => [pin.vendor_id, pin]));
  return campaigns
    .map((campaign, index) => {
      const pin = pinByVendor.get(campaign.merchant_id);
      return {
        campaign,
        index,
        distance: pin ? haversineM(origin, pin) : Number.POSITIVE_INFINITY,
      };
    })
    .sort((a, b) => a.distance - b.distance || a.index - b.index)
    .slice(0, MAX_AD_CAMPAIGNS_PER_PLACEMENT)
    .map(({ campaign }) => campaign);
}
