type AdCampaignDestination = {
  target_type: "store" | "menu_item";
  target_item_id: string | null;
  vendors?: { slug?: string } | { slug?: string }[] | null;
};

function campaignVendorSlug(campaign: AdCampaignDestination) {
  const vendor = Array.isArray(campaign.vendors) ? campaign.vendors[0] : campaign.vendors;
  return vendor?.slug;
}

export function adCampaignHref(campaign: AdCampaignDestination) {
  const vendorSlug = campaignVendorSlug(campaign);
  if (!vendorSlug) return "/";
  if (campaign.target_type === "menu_item" && campaign.target_item_id) {
    return `/v/${vendorSlug}/i/${campaign.target_item_id}`;
  }
  return `/v/${vendorSlug}`;
}

export function trackAdCampaignClick(campaignId: string) {
  const url = `/api/ad-campaigns/${campaignId}/track`;
  const payload = JSON.stringify({ type: "click" });
  if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function"
    && navigator.sendBeacon(url, new Blob([payload], { type: "application/json" }))) {
    return;
  }
  void fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: payload,
    keepalive: true,
  }).then((response) => {
    if (!response.ok) throw new Error(`Campaign click tracking failed (${response.status}).`);
  }).catch((error: unknown) => {
    console.error("Could not track campaign click.", error);
  });
}
