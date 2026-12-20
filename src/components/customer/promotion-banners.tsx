"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { adCampaignHref, trackAdCampaignClick } from "@/lib/ad-campaign-destination";
import { useRealtimeRefresh } from "@/lib/realtime/use-realtime-refresh";
import { AD_TEMPLATES, normalizeAdCampaignAccentColor } from "@/lib/ad-templates";
import { useSelectedDeliveryLocation } from "@/hooks/useSelectedDeliveryLocation";
import {
  type PromotionBannerCampaign,
  type PromotionBannerTemplateKey,
} from "@/lib/promotion-banner-templates";
import { promotionCarouselTargetPosition, promotionSlideIndex } from "@/lib/promotion-carousel";

type BannerContent = {
  id: string;
  templateKey: PromotionBannerTemplateKey;
  eyebrow: string;
  title: string;
  description: string;
  imageUrl: string;
  href: string;
  ctaLabel: string;
  adCampaignId?: string;
  accentColor?: string;
};

type AdCampaign = {
  id: string;
  headline: string | null;
  subtext: string | null;
  cta_label: string;
  image_url: string | null;
  accent_color: string;
  target_type: "store" | "menu_item";
  target_item_id: string | null;
  vendors?: { slug?: string; business_name?: string; is_open?: boolean; next_open_at?: string | null } | { slug?: string; business_name?: string; is_open?: boolean; next_open_at?: string | null }[];
};

const PROMOTION_TABLES = ["marketplace_promotion_banners", "ad_campaigns"] as const;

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

function toAdBanner(campaign: AdCampaign): BannerContent {
  const vendor = Array.isArray(campaign.vendors) ? campaign.vendors[0] : campaign.vendors;
  const opensAt = vendor?.next_open_at;
  return {
    id: `ad-${campaign.id}`,
    templateKey: "green",
    eyebrow: "SPONSORED",
    title: campaign.headline || vendor?.business_name || "Featured local shop",
    description: vendor?.is_open === false
      ? opensAt
        ? `Closed · Opens at ${new Date(opensAt).toLocaleTimeString("en-ZA", { hour: "numeric", minute: "2-digit", timeZone: "Africa/Johannesburg" })}`
        : "Closed · Browse the menu"
      : campaign.subtext || "Explore this featured local menu.",
    imageUrl: campaign.image_url || "/assets/categories/Wings.webp",
    href: adCampaignHref(campaign),
    ctaLabel: campaign.cta_label,
    adCampaignId: campaign.id,
    accentColor: normalizeAdCampaignAccentColor(campaign.accent_color),
  };
}

export function PromotionBanners() {
  const selectedLocation = useSelectedDeliveryLocation();
  const selectedLat = selectedLocation?.lat;
  const selectedLng = selectedLocation?.lng;
  const [campaigns, setCampaigns] = useState<BannerContent[]>([]);
  const [rotationSeconds, setRotationSeconds] = useState(5);
  const [position, setPosition] = useState(0);
  const [repositioning, setRepositioning] = useState(false);
  const [paused, setPaused] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [dragOffset, setDragOffset] = useState(0);
  const pointerRef = useRef<{ id: number; x: number; y: number; width: number; offset: number; horizontal: boolean } | null>(null);
  const requestRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);
  const suppressClick = useRef(false);
  const trackedAds = useRef(new Set<string>());
  const banners = campaigns;
  const slideCount = banners.length;
  const carouselSlides = slideCount > 1
    ? [banners[slideCount - 1], ...banners, banners[0]]
    : banners;
  const carouselKey = banners.map((banner) => banner.id).join("|");
  const active = slideCount > 1 ? Math.min(Math.max(position - 1, 0), slideCount - 1) : 0;
  const trackPercent = position * 100;

  const load = useCallback(async () => {
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    const requestId = ++requestIdRef.current;
    const timeout = window.setTimeout(() => controller.abort(), 10_000);
    try {
      const adParams = new URLSearchParams({ placement: "hero_carousel" });
      if (selectedLat !== undefined && selectedLng !== undefined) {
        adParams.set("lat", String(selectedLat));
        adParams.set("lng", String(selectedLng));
      }
      const [bannerResult, adResult] = await Promise.allSettled([
        fetch("/api/promotion-banners", { cache: "no-store", signal: controller.signal })
          .then(async (response) => {
            if (!response.ok) throw new Error("Could not load promotional banners.");
            const body = await response.json() as { banners?: PromotionBannerCampaign[] };
            if (!Array.isArray(body.banners)) throw new Error("Promotional banners response was invalid.");
            return body.banners.map(toBanner);
          }),
        fetch(`/api/ad-campaigns?${adParams}`, { cache: "no-store", signal: controller.signal })
          .then(async (response) => {
            if (!response.ok) throw new Error("Could not load sponsored banners.");
            const body = await response.json() as { campaigns: AdCampaign[]; rotationSeconds?: number };
            if (!Array.isArray(body.campaigns)) throw new Error("Sponsored banners response was invalid.");
            return body;
          }),
      ]);
      if (controller.signal.aborted || requestId !== requestIdRef.current) return;
      if (bannerResult.status === "rejected") console.error("Could not load promotional banners.", bannerResult.reason);
      if (adResult.status === "rejected") console.error("Could not load sponsored banners.", adResult.reason);
      const platformBanners = bannerResult.status === "fulfilled" ? bannerResult.value : [];
      const paidBanners = adResult.status === "fulfilled" ? adResult.value.campaigns.map(toAdBanner) : [];
      const nextCampaigns = [...platformBanners, ...paidBanners];
      if (requestId === requestIdRef.current) {
        const configuredRotation = Number(adResult.status === "fulfilled" ? adResult.value.rotationSeconds : 5);
        setRotationSeconds(Number.isFinite(configuredRotation) && configuredRotation > 0 ? configuredRotation : 5);
        if (bannerResult.status === "fulfilled" || adResult.status === "fulfilled") setCampaigns(nextCampaigns);
      }
    } finally {
      window.clearTimeout(timeout);
      if (requestRef.current === controller) requestRef.current = null;
    }
  }, [selectedLat, selectedLng]);

  useEffect(() => {
    void load().catch((error: unknown) => {
      if (error instanceof DOMException && error.name === "AbortError") return;
      console.error("Could not refresh promotional banners.", error);
    });
    return () => requestRef.current?.abort();
  }, [load]);
  useRealtimeRefresh({
    channelName: "homepage-promotion-banners",
    table: PROMOTION_TABLES,
    onChange: load,
    enabled: Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY),
    pollIntervalMs: 60_000,
  });

  useLayoutEffect(() => {
    setPosition(slideCount > 1 ? 1 : 0);
    setDragOffset(0);
  }, [carouselKey, slideCount]);

  useEffect(() => {
    for (const banner of banners) {
      if (!banner.adCampaignId || trackedAds.current.has(banner.adCampaignId)) continue;
      trackedAds.current.add(banner.adCampaignId);
      void fetch(`/api/ad-campaigns/${banner.adCampaignId}/track`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "impression" }),
      }).catch(() => undefined);
    }
  }, [banners]);

  const move = useCallback((direction: -1 | 1) => {
    if (slideCount < 2 || repositioning) return;
    setPosition((current) => promotionCarouselTargetPosition(current, slideCount, direction));
  }, [repositioning, slideCount]);

  useEffect(() => {
    if (paused || slideCount < 2) return;
    const interval = window.setInterval(() => move(1), rotationSeconds * 1000);
    return () => window.clearInterval(interval);
  }, [move, paused, rotationSeconds, slideCount]);

  function onPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (slideCount < 2 || !event.isPrimary || (event.pointerType === "mouse" && event.button !== 0)) return;
    pointerRef.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      width: event.currentTarget.clientWidth,
      offset: 0,
      horizontal: false,
    };
    setPaused(true);
  }

  function onPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    const pointer = pointerRef.current;
    if (!pointer || pointer.id !== event.pointerId) return;
    const offset = event.clientX - pointer.x;
    const verticalOffset = event.clientY - pointer.y;
    if (!pointer.horizontal && Math.abs(offset) > 8 && Math.abs(offset) > Math.abs(verticalOffset)) {
      pointer.horizontal = true;
      event.currentTarget.setPointerCapture(event.pointerId);
      setDragging(true);
    }
    if (!pointer.horizontal) return;
    pointer.offset = offset;
    event.preventDefault();
    setDragOffset(offset);
  }

  function onPointerUp(event: React.PointerEvent<HTMLDivElement>, cancelled = false) {
    const pointer = pointerRef.current;
    if (!pointer || pointer.id !== event.pointerId) return;
    pointerRef.current = null;
    if (pointer.horizontal) {
      const threshold = Math.max(42, pointer.width * 0.16);
      if (!cancelled && Math.abs(pointer.offset) >= threshold) {
        move(pointer.offset < 0 ? 1 : -1);
        suppressClick.current = true;
        window.setTimeout(() => { suppressClick.current = false; }, 350);
      }
      setDragOffset(0);
      setDragging(false);
    }
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setPaused(false);
  }

  function onTransitionEnd(event: React.TransitionEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget || event.propertyName !== "transform") return;
    if (position === 0 || position === slideCount + 1) {
      setRepositioning(true);
      setPosition(position === 0 ? slideCount : 1);
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => setRepositioning(false));
      });
    }
  }

  if (!banners.length) return null;

  return <section
    className="cm-promo-section"
    aria-label="Fetcha highlights"
    onMouseEnter={() => setPaused(true)}
    onMouseLeave={() => setPaused(false)}
    onFocusCapture={() => setPaused(true)}
    onBlurCapture={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setPaused(false);
    }}
  >
    <div
      className="cm-promo-stage"
      aria-roledescription="carousel"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(event) => onPointerUp(event)}
      onPointerCancel={(event) => onPointerUp(event, true)}
      onClickCapture={(event) => {
        if (!suppressClick.current) return;
        event.preventDefault();
        event.stopPropagation();
        suppressClick.current = false;
      }}
    >
      <div
        className={`cm-promo-track${dragging ? " is-dragging" : ""}${repositioning ? " is-repositioning" : ""}`}
        style={{ transform: `translate3d(calc(-${trackPercent}% + ${dragOffset}px), 0, 0)` }}
        onTransitionEnd={onTransitionEnd}
      >
        {carouselSlides.map((banner, index) => {
          const clone = slideCount > 1 && (index === 0 || index === carouselSlides.length - 1);
          const logicalIndex = promotionSlideIndex(index, slideCount, clone);
          const isActive = !clone && logicalIndex === active;
          const adCampaignId = banner.adCampaignId;
          if (adCampaignId) {
            return <article
              key={`${clone ? `clone-${index}` : "slide"}-${banner.id}`}
              className="cm-promo-banner cm-promo-ad"
              role="group"
              aria-roledescription="slide"
              aria-label={`${logicalIndex + 1} of ${slideCount}`}
              aria-hidden={!isActive}
            >
              <Link
                className="cm-ad-hero"
                style={{ "--ad-accent": banner.accentColor ?? "#25400f" } as React.CSSProperties}
                href={banner.href}
                tabIndex={isActive ? 0 : -1}
                draggable={false}
                onClick={() => trackAdCampaignClick(adCampaignId)}
              >
                {banner.imageUrl && <Image src={banner.imageUrl} alt="" fill sizes="(max-width: 640px) 100vw, 700px" draggable={false} unoptimized />}
                <span>
                  <em>Sponsored</em>
                  <strong>{banner.title}</strong>
                  <small>{banner.description}</small>
                  <b>{banner.ctaLabel}</b>
                </span>
              </Link>
            </article>;
          }
          if (AD_TEMPLATES.some((template) => template.id === banner.templateKey)) {
            return <article
              key={`${clone ? `clone-${index}` : "slide"}-${banner.id}`}
              className={`cm-promo-banner cm-promo-vendor-template cm-promo-vendor-template--${banner.templateKey}`}
              role="group"
              aria-roledescription="slide"
              aria-label={`${logicalIndex + 1} of ${slideCount}`}
              aria-hidden={!isActive}
            >
              <Link className="cm-promo-vendor-link" href={banner.href} tabIndex={isActive ? 0 : -1} draggable={false}>
                <Image className="cm-promo-vendor-image" src={banner.imageUrl} alt="" width={1200} height={600} draggable={false} unoptimized />
                <span className="cm-promo-vendor-copy">
                  <em>{banner.eyebrow}</em>
                  <strong>{banner.title}</strong>
                  {banner.description && <small>{banner.description}</small>}
                  <b>{banner.ctaLabel}</b>
                </span>
              </Link>
            </article>;
          }
          return <article
            key={`${clone ? `clone-${index}` : "slide"}-${banner.id}`}
            className={`cm-promo-banner cm-promo-banner--${banner.templateKey}`}
            role="group"
            aria-roledescription="slide"
            aria-label={`${logicalIndex + 1} of ${slideCount}`}
            aria-hidden={!isActive}
          >
            <Link className="cm-promo-link" href={banner.href} tabIndex={isActive ? 0 : -1} draggable={false}>
              <div className="cm-promo-copy">
                <span className="cm-promo-eyebrow">{banner.eyebrow}</span>
                <h2>{banner.title}</h2>
                <p>{banner.description}</p>
                <span className="cm-promo-cta">{banner.ctaLabel} <span aria-hidden>→</span></span>
              </div>
              <Image className="cm-promo-image" src={banner.imageUrl} alt="" width={148} height={148} draggable={false} unoptimized />
            </Link>
          </article>;
        })}
      </div>
    </div>
  </section>;
}
