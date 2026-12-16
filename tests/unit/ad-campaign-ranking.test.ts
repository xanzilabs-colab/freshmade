import { describe, expect, it } from "vitest";
import { rankAdCampaignsByLocation } from "@/lib/ad-campaign-ranking";

const campaigns = [
  { id: "far", merchant_id: "vendor-far" },
  { id: "near", merchant_id: "vendor-near" },
  { id: "unlocated", merchant_id: "vendor-unlocated" },
];

describe("rankAdCampaignsByLocation", () => {
  it("orders campaigns by distance from the selected customer location", () => {
    expect(rankAdCampaignsByLocation(campaigns, [
      { vendor_id: "vendor-far", lat: -25.9, lng: 28.1 },
      { vendor_id: "vendor-near", lat: -25.75, lng: 28.2 },
    ], { lat: -25.76, lng: 28.21 }).map(({ id }) => id)).toEqual([
      "near",
      "far",
      "unlocated",
    ]);
  });

  it("keeps the existing order when no delivery location is selected", () => {
    expect(rankAdCampaignsByLocation(campaigns, [], null).map(({ id }) => id))
      .toEqual(["far", "near", "unlocated"]);
  });

  it("caps each placement at ten campaigns", () => {
    const manyCampaigns = Array.from({ length: 12 }, (_, index) => ({
      id: `campaign-${index}`,
      merchant_id: `vendor-${index}`,
    }));
    expect(rankAdCampaignsByLocation(manyCampaigns, [], null)).toHaveLength(10);
  });
});
