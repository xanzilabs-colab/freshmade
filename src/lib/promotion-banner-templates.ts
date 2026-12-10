export type PromotionBannerTemplateKey = "green" | "orange";
export type PromotionBannerGroupKey = "full_banner" | "two_liner" | "single_hook";

export const PROMOTION_BANNER_GROUPS: { key: PromotionBannerGroupKey; label: string }[] = [
  { key: "full_banner", label: "Full banner" },
  { key: "two_liner", label: "2 liner" },
  { key: "single_hook", label: "Single hook" },
];

export type PromotionBannerTemplate = {
  key: PromotionBannerTemplateKey;
  groupKey: PromotionBannerGroupKey;
  eyebrow: string;
  title: string;
  description: string;
  imageUrl: string;
  href: string;
  ctaLabel: string;
};

export type PromotionBannerCampaign = {
  id: string;
  templateKey: PromotionBannerTemplateKey;
  groupKey: PromotionBannerGroupKey;
  eyebrow: string;
  title: string;
  description: string;
  ctaLabel: string;
  href: string;
  imageUrl: string;
  sortOrder: number;
  isActive: boolean;
  startsAt: string;
  endsAt: string | null;
  createdAt: string;
};

export const PROMOTION_BANNER_TEMPLATES: PromotionBannerTemplate[] = [
  {
    key: "green",
    groupKey: "full_banner",
    eyebrow: "FRESH FROM YOUR NEIGHBOURHOOD",
    title: "Good food, made close.",
    description: "Meet the cooks, bakers and growers around you.",
    imageUrl: "https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=800&q=85",
    href: "#market-results",
    ctaLabel: "Explore local food",
  },
  {
    key: "orange",
    groupKey: "full_banner",
    eyebrow: "MADE HERE, FOR YOU",
    title: "Find your new favourite.",
    description: "Explore fresh menus from local shops.",
    imageUrl: "https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=800&q=85",
    href: "#market-results",
    ctaLabel: "Explore local food",
  },
];

export function isSafePromotionBannerHref(value: string) {
  try {
    const url = new URL(value, "https://freshmade.invalid");
    if (value.startsWith("#")) return url.origin === "https://freshmade.invalid";
    if (value.startsWith("/")) return !value.startsWith("//") && url.origin === "https://freshmade.invalid";
    return (value.startsWith("https://") || value.startsWith("http://"))
      && (url.protocol === "https:" || url.protocol === "http:");
  } catch {
    return false;
  }
}
