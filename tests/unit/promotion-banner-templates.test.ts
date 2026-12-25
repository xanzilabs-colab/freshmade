import { describe, expect, it } from "vitest";
import { initialPromotionBannerIndex } from "@/lib/promotion-banner-templates";

describe("initial promotion banner slide", () => {
  it("starts on the first uploaded image campaign", () => {
    expect(initialPromotionBannerIndex([
      { bannerMode: "template" },
      { bannerMode: "template" },
      { bannerMode: "image" },
      { bannerMode: "image" },
    ])).toBe(2);
  });

  it("starts on the first banner when there is no uploaded image campaign", () => {
    expect(initialPromotionBannerIndex([
      { bannerMode: "template" },
      { bannerMode: "template" },
    ])).toBe(0);
    expect(initialPromotionBannerIndex([])).toBe(0);
  });
});
