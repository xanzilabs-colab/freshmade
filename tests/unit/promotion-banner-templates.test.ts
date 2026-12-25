import { describe, expect, it } from "vitest";
import { initialPromotionBannerIndex, selectHeroPromotionBanners } from "@/lib/promotion-banner-templates";

describe("hero promotion banners", () => {
  it("only includes full hero banners, not mid-page and strip campaigns", () => {
    const banners = [
      { id: "image", groupKey: "full_banner" as const },
      { id: "mid", groupKey: "two_liner" as const },
      { id: "strip", groupKey: "single_hook" as const },
    ];
    expect(selectHeroPromotionBanners(banners).map(({ id }) => id)).toEqual(["image"]);
  });
});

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
