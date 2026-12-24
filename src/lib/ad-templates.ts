export type AdPlacement = "hero_carousel" | "mid_banner" | "thin_strip" | "sponsored_listing" | "featured_partner_spotlight";
export type AdTemplateType = "full_hero" | "two_liner" | "single_hook" | "store_card";
export const MAX_AD_CAMPAIGNS_PER_PLACEMENT = 10;

export type AdTemplate = {
  id: string;
  name: string;
  placement: Exclude<AdPlacement, "sponsored_listing">;
  templateType: Exclude<AdTemplateType, "store_card">;
  headline: string;
  subtext: string;
  ctaLabel: string;
  accentColor: string;
  imageUrl: string;
};

// Update starter copy and images here. The builder and preview both consume this registry.
export const AD_TEMPLATES = [
  {
    id: "weekend-feast-hero",
    name: "Weekend Feast Hero",
    placement: "hero_carousel",
    templateType: "full_hero",
    headline: "Weekend Family Kota Feast",
    subtext: "Loaded double kotas + 2L cold drink combo",
    ctaLabel: "Order Now",
    accentColor: "#006060",
    imageUrl: "https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=1200&q=85",
  },
  {
    id: "payday-combo-split",
    name: "Payday Combo Split",
    placement: "mid_banner",
    templateType: "two_liner",
    headline: "Lunch Special Deal",
    subtext: "Freshly grilled chicken & chips ready for fast delivery",
    ctaLabel: "Claim Deal",
    accentColor: "#FFC149",
    imageUrl: "https://images.unsplash.com/photo-1598515214211-89d3c73ae83b?auto=format&fit=crop&w=600&q=85",
  },
  {
    id: "flash-deal-strip",
    name: "Flash Deal Strip",
    placement: "thin_strip",
    templateType: "single_hook",
    headline: "🔥 Buy 2 Kotas, Get Free Chips Today!",
    subtext: "",
    ctaLabel: "View Deal",
    accentColor: "#004F50",
    imageUrl: "https://images.unsplash.com/photo-1572802419224-296b0aeee0d9?auto=format&fit=crop&w=240&q=85",
  },
] satisfies AdTemplate[];

export const AD_CAMPAIGN_ACCENT_COLORS = [
  ...new Set([...AD_TEMPLATES.map((template) => template.accentColor), "#006060", "#FFC149"]),
];
export const DEFAULT_AD_CAMPAIGN_ACCENT_COLOR = AD_CAMPAIGN_ACCENT_COLORS[0];

export function adCampaignHeadlineMaxLength(placement: AdPlacement) {
  if (placement === "thin_strip") return 45;
  if (placement === "mid_banner") return 28;
  return 30;
}

export function normalizeAdCampaignAccentColor(value: string) {
  const accentColor = value.trim().toUpperCase();
  return /^#[0-9A-F]{6}$/.test(accentColor) ? accentColor : DEFAULT_AD_CAMPAIGN_ACCENT_COLOR;
}

export function adCampaignForegroundColor(value: string) {
  const accentColor = normalizeAdCampaignAccentColor(value);
  const channels = [1, 3, 5].map((offset) => {
    const channel = parseInt(accentColor.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const luminance = channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  return luminance > 0.179 ? "#000000" : "#ffffff";
}

export type AdTemplateId = (typeof AD_TEMPLATES)[number]["id"];

export const AD_PRICING = {
  hero_carousel: 90,
  mid_banner: 60,
  thin_strip: 35,
  sponsored_listing: 45,
  featured_partner_spotlight: 0,
} as const;

export const AD_DURATION_MULTIPLIERS = {
  "24h": 1,
  "48h": 1.8,
  "72h": 2.5,
  "7d": 5,
} as const;

export const AD_DURATION_HOURS = {
  "24h": 24,
  "48h": 48,
  "72h": 72,
  "7d": 168,
} as const;

export function adCampaignPrice(placement: AdPlacement, duration: keyof typeof AD_DURATION_MULTIPLIERS) {
  return adCampaignPriceFromRateCents(AD_PRICING[placement] * 100, duration);
}

export function adCampaignPriceFromRateCents(rateCents: number, duration: keyof typeof AD_DURATION_MULTIPLIERS) {
  return Math.round((rateCents / 100) * AD_DURATION_MULTIPLIERS[duration] / 5) * 5;
}
