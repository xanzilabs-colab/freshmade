import { describe, expect, it } from "vitest";
import {
  AD_CAMPAIGN_ACCENT_COLORS,
  DEFAULT_AD_CAMPAIGN_ACCENT_COLOR,
  normalizeAdCampaignAccentColor,
} from "@/lib/ad-templates";

describe("ad campaign accent colors", () => {
  it("uses the colors from the admin campaign templates", () => {
    expect(AD_CAMPAIGN_ACCENT_COLORS).toEqual(["#E63946", "#F77F00", "#1D3557"]);
  });

  it("keeps approved colors and replaces legacy custom colors", () => {
    expect(normalizeAdCampaignAccentColor("#f77f00")).toBe("#F77F00");
    expect(normalizeAdCampaignAccentColor("#7A3E8E")).toBe(DEFAULT_AD_CAMPAIGN_ACCENT_COLOR);
  });
});
