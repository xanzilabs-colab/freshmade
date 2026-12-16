import { describe, expect, it } from "vitest";
import {
  AD_CAMPAIGN_ACCENT_COLORS,
  DEFAULT_AD_CAMPAIGN_ACCENT_COLOR,
  adCampaignForegroundColor,
  adCampaignHeadlineMaxLength,
  normalizeAdCampaignAccentColor,
} from "@/lib/ad-templates";

describe("ad campaign accent colors", () => {
  it("includes the template colors plus Fetcha teal and order yellow", () => {
    expect(AD_CAMPAIGN_ACCENT_COLORS).toEqual(["#E63946", "#F77F00", "#1D3557", "#04BDB7", "#FFC149"]);
  });

  it("keeps valid custom hex colors and normalizes their case", () => {
    expect(normalizeAdCampaignAccentColor("#f77f00")).toBe("#F77F00");
    expect(normalizeAdCampaignAccentColor("#04bdb7")).toBe("#04BDB7");
    expect(normalizeAdCampaignAccentColor("#ffc149")).toBe("#FFC149");
    expect(normalizeAdCampaignAccentColor("#7a3e8e")).toBe("#7A3E8E");
    expect(normalizeAdCampaignAccentColor("not-a-color")).toBe(DEFAULT_AD_CAMPAIGN_ACCENT_COLOR);
  });

  it("chooses readable foreground colors for yellow and dark accents", () => {
    expect(adCampaignForegroundColor("#FFC149")).toBe("#000000");
    expect(adCampaignForegroundColor("#1D3557")).toBe("#ffffff");
  });
});

describe("ad campaign headline limits", () => {
  it("allows the longer strip headline while matching other placements to their editor limits", () => {
    expect(adCampaignHeadlineMaxLength("thin_strip")).toBe(45);
    expect(adCampaignHeadlineMaxLength("hero_carousel")).toBe(30);
    expect(adCampaignHeadlineMaxLength("mid_banner")).toBe(28);
  });
});
