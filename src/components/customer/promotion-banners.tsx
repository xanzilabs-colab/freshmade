"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRealtimeRefresh } from "@/lib/realtime/use-realtime-refresh";
import {
  PROMOTION_BANNER_TEMPLATES,
  type PromotionBannerCampaign,
  type PromotionBannerTemplateKey,
} from "@/lib/promotion-banner-templates";

type BannerContent = {
  id: string;
  templateKey: PromotionBannerTemplateKey;
  eyebrow: string;
  title: string;
  description: string;
  imageUrl: string;
  href: string;
  ctaLabel: string;
};

const FALLBACK_BANNERS: BannerContent[] = PROMOTION_BANNER_TEMPLATES.map((template) => ({
  id: `fallback-${template.key}`,
  templateKey: template.key,
  eyebrow: template.eyebrow,
  title: template.title,
  description: template.description,
  imageUrl: template.imageUrl,
  href: template.href,
  ctaLabel: template.ctaLabel,
}));

function toBanner(campaign: PromotionBannerCampaign): BannerContent {
  return {
    id: campaign.id,
    templateKey: campaign.templateKey,
    eyebrow: campaign.eyebrow,
    title: campaign.title,
    description: campaign.description,
    imageUrl: campaign.imageUrl,
    href: campaign.href,
    ctaLabel: campaign.ctaLabel,
  };
}

export function PromotionBanners() {
  const [campaigns, setCampaigns] = useState<PromotionBannerCampaign[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const banners = campaigns === null || loadFailed ? FALLBACK_BANNERS : campaigns.map(toBanner);

  const load = useCallback(async () => {
    const response = await fetch("/api/promotion-banners", { cache: "no-store" });
    if (!response.ok) throw new Error("Could not load promotional banners.");
    const body = await response.json() as { banners?: PromotionBannerCampaign[] };
    if (!Array.isArray(body.banners)) throw new Error("Promotional banners response was invalid.");
    setCampaigns(body.banners);
    setLoadFailed(false);
  }, []);

  useEffect(() => {
    void load().catch(() => setLoadFailed(true));
  }, [load]);
  useRealtimeRefresh({
    channelName: "homepage-promotion-banners",
    table: "marketplace_promotion_banners",
    onChange: load,
    enabled: Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY),
    pollIntervalMs: 60_000,
  });

  useEffect(() => {
    setActive((current) => Math.min(current, Math.max(0, banners.length - 1)));
  }, [banners.length]);

  useEffect(() => {
    if (paused || banners.length < 2) return;
    const interval = window.setInterval(() => setActive((current) => (current + 1) % banners.length), 6500);
    return () => window.clearInterval(interval);
  }, [banners.length, paused]);

  if (!banners.length) return null;

  return <section
    className="cm-promo-section"
    aria-label="FreshMade highlights"
    onMouseEnter={() => setPaused(true)}
    onMouseLeave={() => setPaused(false)}
    onFocusCapture={() => setPaused(true)}
    onBlurCapture={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setPaused(false);
    }}
  >
    <div className="cm-promo-stage" aria-roledescription="carousel">
      <div className="cm-promo-track" style={{ transform: `translate3d(-${active * 100}%, 0, 0)` }}>
        {banners.map((banner, index) => <article
          key={banner.id}
          className={`cm-promo-banner cm-promo-banner--${banner.templateKey}`}
          role="group"
          aria-roledescription="slide"
          aria-label={`${index + 1} of ${banners.length}`}
          aria-hidden={index !== active}
        >
          <Link className="cm-promo-link" href={banner.href} tabIndex={index === active ? 0 : -1}>
            <div className="cm-promo-copy">
              <span className="cm-promo-eyebrow">{banner.eyebrow}</span>
              <h2>{banner.title}</h2>
              <p>{banner.description}</p>
              <span className="cm-promo-cta">{banner.ctaLabel} <span aria-hidden>→</span></span>
            </div>
            <Image className="cm-promo-image" src={banner.imageUrl} alt="" width={148} height={148} unoptimized />
          </Link>
        </article>)}
      </div>
      {banners.length > 1 && <>
        <button className="cm-promo-arrow cm-promo-arrow--previous" type="button" aria-label="Previous banner" onClick={() => setActive((current) => (current - 1 + banners.length) % banners.length)}>‹</button>
        <button className="cm-promo-arrow cm-promo-arrow--next" type="button" aria-label="Next banner" onClick={() => setActive((current) => (current + 1) % banners.length)}>›</button>
      </>}
    </div>
    {banners.length > 1 && <div className="cm-promo-dots" aria-label="Choose a banner">
      {banners.map((banner, index) => <button
        key={banner.id}
        type="button"
        className={index === active ? "is-active" : ""}
        aria-label={`Show banner ${index + 1}`}
        aria-current={index === active ? "true" : undefined}
        onClick={() => setActive(index)}
      />)}
    </div>}
  </section>;
}
