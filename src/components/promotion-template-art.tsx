import Image from "next/image";
import type { CSSProperties } from "react";
import { adCampaignForegroundColor, type AdTemplateType } from "@/lib/ad-templates";

type PromotionTemplateArtProps = {
  templateType: Exclude<AdTemplateType, "store_card">;
  name: string;
  headline: string;
  subtext?: string | null;
  ctaLabel: string;
  accentColor: string;
  imageUrl?: string | null;
};

export function PromotionTemplateArt({
  templateType,
  name,
  headline,
  subtext,
  ctaLabel,
  accentColor,
  imageUrl,
}: PromotionTemplateArtProps) {
  return (
    <span
      className={`admin-promo-template-art admin-promo-template-art--${templateType}`}
      style={{
        ...(templateType === "single_hook" ? {} : { backgroundColor: accentColor }),
        "--ad-art-color": accentColor,
        "--ad-foreground": adCampaignForegroundColor(accentColor),
      } as CSSProperties}
    >
      {imageUrl && <Image src={imageUrl} alt="" width={600} height={300} unoptimized />}
      <span className="admin-promo-template-art-copy">
        <em>{name}</em>
        <b>{headline}</b>
        {subtext && <small>{subtext}</small>}
        <i>{ctaLabel}</i>
      </span>
    </span>
  );
}
