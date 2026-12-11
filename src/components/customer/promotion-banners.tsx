"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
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
  const [active, setActive] = useState(0);
  const [position, setPosition] = useState(1);
  const [paused, setPaused] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [dragOffset, setDragOffset] = useState(0);
  const pointerRef = useRef<{ id: number; x: number; y: number; width: number; offset: number; horizontal: boolean } | null>(null);
  const requestRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);
  const suppressClick = useRef(false);
  const banners = campaigns === null ? FALLBACK_BANNERS : campaigns.map(toBanner);
  const slideCount = banners.length;
  const carouselSlides = slideCount > 1
    ? [banners[slideCount - 1], ...banners, banners[0]]
    : banners;
  const carouselKey = banners.map((banner) => banner.id).join("|");
  const trackPercent = position * 100;

  const load = useCallback(async () => {
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    const requestId = ++requestIdRef.current;
    const timeout = window.setTimeout(() => controller.abort(), 10_000);
    try {
      const response = await fetch("/api/promotion-banners", { cache: "no-store", signal: controller.signal });
      if (!response.ok) throw new Error("Could not load promotional banners.");
      const body = await response.json() as { banners?: PromotionBannerCampaign[] };
      if (!Array.isArray(body.banners)) throw new Error("Promotional banners response was invalid.");
      if (requestId === requestIdRef.current && body.banners.length > 0) setCampaigns(body.banners);
    } finally {
      window.clearTimeout(timeout);
      if (requestRef.current === controller) requestRef.current = null;
    }
  }, []);

  useEffect(() => {
    void load().catch((error: unknown) => {
      if (error instanceof DOMException && error.name === "AbortError") return;
      console.error("Could not refresh promotional banners.", error);
    });
    return () => requestRef.current?.abort();
  }, [load]);
  useRealtimeRefresh({
    channelName: "homepage-promotion-banners",
    table: "marketplace_promotion_banners",
    onChange: load,
    enabled: Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY),
    pollIntervalMs: 60_000,
  });

  useEffect(() => {
    setActive(0);
    setPosition(slideCount > 1 ? 1 : 0);
    setDragOffset(0);
  }, [carouselKey, slideCount]);

  const move = useCallback((direction: -1 | 1) => {
    if (slideCount < 2) return;
    setActive((current) => (current + direction + slideCount) % slideCount);
    setPosition((current) => current + direction);
  }, [slideCount]);

  useEffect(() => {
    if (paused || slideCount < 2) return;
    const interval = window.setInterval(() => move(1), 6500);
    return () => window.clearInterval(interval);
  }, [move, paused, slideCount]);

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
      setPosition(position === 0 ? slideCount : 1);
    }
  }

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
        className={`cm-promo-track ${dragging ? "is-dragging" : ""}`}
        style={{ transform: `translate3d(calc(-${trackPercent}% + ${dragOffset}px), 0, 0)` }}
        onTransitionEnd={onTransitionEnd}
      >
        {carouselSlides.map((banner, index) => {
          const clone = slideCount > 1 && (index === 0 || index === carouselSlides.length - 1);
          const logicalIndex = clone ? (index === 0 ? slideCount - 1 : 0) : index - 1;
          const isActive = !clone && logicalIndex === active;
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
    {slideCount > 1 && <div className="cm-promo-dots" aria-label="Choose a banner">
      {banners.map((banner, index) => <button
        key={banner.id}
        type="button"
        className={index === active ? "is-active" : ""}
        aria-label={`Show banner ${index + 1}`}
        aria-current={index === active ? "true" : undefined}
        onClick={() => {
          setActive(index);
          setPosition(index + 1);
        }}
      />)}
    </div>}
  </section>;
}
