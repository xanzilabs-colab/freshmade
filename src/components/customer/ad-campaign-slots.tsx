"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useSelectedDeliveryLocation } from "@/hooks/useSelectedDeliveryLocation";
import { adCampaignHref, trackAdCampaignClick } from "@/lib/ad-campaign-destination";
import { adCampaignForegroundColor, MAX_AD_CAMPAIGNS_PER_PLACEMENT, normalizeAdCampaignAccentColor, type AdPlacement } from "@/lib/ad-templates";
import { promotionCarouselTargetPosition, promotionSlideIndex } from "@/lib/promotion-carousel";
import { cachedFetch, peekCachedJson } from "@/lib/client-read-cache";

const AD_CAMPAIGN_CACHE_POLICY = { maxAgeMs: 15_000, staleWhileRevalidateMs: 45_000, browserCache: true };

type Campaign = {
  id: string;
  placement: AdPlacement;
  template_type: "full_hero" | "two_liner" | "single_hook" | "store_card";
  headline: string | null;
  subtext: string | null;
  cta_label: string;
  image_url: string | null;
  accent_color: string;
  target_type: "store" | "menu_item";
  target_item_id: string | null;
  vendors?: {
    slug?: string;
    business_name?: string;
    logo_path?: string;
    is_open?: boolean;
    next_open_at?: string | null;
    cover?: string | null;
    top_items?: { id: string; name: string; price_cents: number; image: string | null }[];
  } | {
    slug?: string;
    business_name?: string;
    logo_path?: string;
    is_open?: boolean;
    next_open_at?: string | null;
    cover?: string | null;
    top_items?: { id: string; name: string; price_cents: number; image: string | null }[];
  }[];
};

function CampaignSplitImage({ src }: { src: string | null }) {
  const [loaded, setLoaded] = useState(false);
  return <div className="cm-ad-split-image">
    <Image src="/assets/categories/Plates.webp" alt="" fill sizes="(max-width: 640px) 42vw, 260px" unoptimized />
    {src && <Image
      className={`cm-ad-split-image-remote${loaded ? " is-loaded" : ""}`}
      src={src}
      alt=""
      fill
      sizes="(max-width: 640px) 42vw, 260px"
      unoptimized
      onLoad={() => setLoaded(true)}
    />}
  </div>;
}

function renderCampaign(campaign: Campaign, tabIndex: number) {
  const vendor = Array.isArray(campaign.vendors) ? campaign.vendors[0] : campaign.vendors;
  const href = adCampaignHref(campaign);
  const accentColor = normalizeAdCampaignAccentColor(campaign.accent_color);
  const onClick = () => trackAdCampaignClick(campaign.id);
  const closedMessage = vendor?.is_open === false
    ? vendor.next_open_at
      ? `Closed · Opens at ${new Date(vendor.next_open_at).toLocaleTimeString("en-ZA", { hour: "numeric", minute: "2-digit", timeZone: "Africa/Johannesburg" })}`
      : "Closed"
    : null;
  if (campaign.placement === "featured_partner_spotlight") return <article className="cm-featured-partner">
    <Link className="cm-ad-hero" style={{ background: accentColor }} href={href} tabIndex={tabIndex} onClick={onClick}>
      {campaign.image_url && <Image src={campaign.image_url} alt="" fill sizes="(max-width: 640px) 100vw, 700px" unoptimized />}
      <span><em>Sponsored</em><strong>{campaign.headline || vendor?.business_name}</strong>{closedMessage && <small>{closedMessage}</small>}{campaign.subtext && <small>{campaign.subtext}</small>}<b>{campaign.cta_label}</b></span>
    </Link>
    {vendor?.top_items && vendor.top_items.length > 0 && <div className="cm-featured-partner-products">
      {vendor.top_items.slice(0, 4).map((item) => <Link key={item.id} href={adCampaignHref({ ...campaign, target_type: "menu_item", target_item_id: item.id, vendors: vendor })} onClick={onClick}>
        <span>{item.image && <Image src={item.image} alt="" fill sizes="92px" unoptimized />}</span><b>{item.name}</b><small>R{(item.price_cents / 100).toFixed(2)}</small>
      </Link>)}
    </div>}
  </article>;
  if (campaign.template_type === "store_card") return <Link className="cm-ad-sponsored-card" href={href} tabIndex={tabIndex} onClick={onClick}>
    <span className="cm-ad-sponsored-label">Sponsored</span><strong>{vendor?.business_name ?? "Local shop"}</strong><small>View menu · Fast local delivery</small>
  </Link>;
  if (campaign.template_type === "single_hook") return <Link
    className="cm-ad-hero cm-ad-thin-strip"
    style={{ background: accentColor }}
    href={href}
    tabIndex={tabIndex}
    onClick={onClick}
  >
    {campaign.image_url && <Image src={campaign.image_url} alt="" fill sizes="(max-width: 640px) 100vw, 700px" unoptimized />}
    <span><em>Sponsored</em><strong>{campaign.headline}</strong>{campaign.subtext && <small>{campaign.subtext}</small>}<b>{campaign.cta_label}</b></span>
  </Link>;
  if (campaign.template_type === "two_liner") {
    const foreground = adCampaignForegroundColor(accentColor);
    return <Link
      className="cm-ad-split"
      style={{
        "--ad-accent": accentColor,
        "--ad-foreground": foreground,
        "--ad-shade": foreground === "#000000" ? "#fff" : "#000",
      } as React.CSSProperties}
      href={href}
      tabIndex={tabIndex}
      onClick={onClick}
    >
    <span><em>Sponsored</em><strong>{campaign.headline}</strong>{closedMessage && <small>{closedMessage}</small>}<small>{campaign.subtext}</small><b>{campaign.cta_label}</b></span>
    <CampaignSplitImage src={campaign.image_url} />
    </Link>;
  }
  return <Link className="cm-ad-hero" style={{ background: accentColor }} href={href} tabIndex={tabIndex} onClick={onClick}>
    {campaign.image_url && <Image src={campaign.image_url} alt="" fill sizes="(max-width: 640px) 100vw, 700px" unoptimized />}
    <span><em>Sponsored</em><strong>{campaign.headline}</strong>{closedMessage && <small>{closedMessage}</small>}<small>{campaign.subtext}</small><b>{campaign.cta_label}</b></span>
  </Link>;
}

export function AdCampaignSlots({ placement }: { placement: AdPlacement }) {
  const selectedLocation = useSelectedDeliveryLocation();
  const selectedLat = selectedLocation?.lat;
  const selectedLng = selectedLocation?.lng;
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [rotationSeconds, setRotationSeconds] = useState(5);
  const [position, setPosition] = useState(0);
  const [repositioning, setRepositioning] = useState(false);
  const [paused, setPaused] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [dragOffset, setDragOffset] = useState(0);
  const pointerRef = useRef<{ id: number; x: number; y: number; width: number; offset: number; horizontal: boolean } | null>(null);
  const suppressClick = useRef(false);
  const tracked = useRef(new Set<string>());
  const campaignKey = campaigns.map((campaign) => campaign.id).join("|");
  const carouselSlides = campaigns.length > 1
    ? [campaigns[campaigns.length - 1], ...campaigns, campaigns[0]]
    : campaigns;
  const active = campaigns.length > 1
    ? Math.min(Math.max(position - 1, 0), campaigns.length - 1)
    : 0;
  const trackPercent = position * 100;

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const params = new URLSearchParams({ placement });
    if (selectedLat !== undefined && selectedLng !== undefined) {
      params.set("lat", String(selectedLat));
      params.set("lng", String(selectedLng));
    }
    const url = `/api/ad-campaigns?${params}`;
    const cached = peekCachedJson<{ campaigns?: Campaign[]; rotationSeconds?: number }>(url, AD_CAMPAIGN_CACHE_POLICY);
    if (cached) {
      setCampaigns((cached.campaigns ?? []).slice(0, MAX_AD_CAMPAIGNS_PER_PLACEMENT));
      const configuredRotation = Number(cached.rotationSeconds);
      setRotationSeconds(Number.isFinite(configuredRotation) && configuredRotation > 0 ? configuredRotation : 5);
    }
    void cachedFetch(url, { signal: controller.signal }, AD_CAMPAIGN_CACHE_POLICY)
      .then(async (response) => {
        const body = await response.json() as { campaigns?: Campaign[]; rotationSeconds?: number; error?: string };
        if (!response.ok) throw new Error(body.error ?? "Could not load sponsored campaigns.");
        if (active) {
          setCampaigns((body.campaigns ?? []).slice(0, MAX_AD_CAMPAIGNS_PER_PLACEMENT));
          const configuredRotation = Number(body.rotationSeconds);
          setRotationSeconds(Number.isFinite(configuredRotation) && configuredRotation > 0 ? configuredRotation : 5);
        }
      })
      .catch((error: unknown) => {
        if (!active || (error instanceof DOMException && error.name === "AbortError")) return;
        console.error("Could not load sponsored campaigns.", error);
      });
    return () => { active = false; controller.abort(); };
  }, [placement, selectedLat, selectedLng]);

  useEffect(() => {
    for (const campaign of campaigns) {
      if (tracked.current.has(campaign.id)) continue;
      tracked.current.add(campaign.id);
      void fetch(`/api/ad-campaigns/${campaign.id}/track`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "impression" }),
      }).catch((error: unknown) => console.error("Could not track campaign impression.", error));
    }
  }, [campaigns]);

  useLayoutEffect(() => {
    setPosition(campaigns.length > 1 ? 1 : 0);
    setDragOffset(0);
  }, [campaignKey, campaigns.length]);

  const move = useCallback((direction: -1 | 1) => {
    if (campaigns.length < 2 || repositioning) return;
    setPosition((current) => promotionCarouselTargetPosition(current, campaigns.length, direction));
  }, [campaigns.length, repositioning]);

  useEffect(() => {
    if (paused || campaigns.length < 2) return;
    const interval = window.setInterval(() => move(1), rotationSeconds * 1000);
    return () => window.clearInterval(interval);
  }, [campaigns.length, move, paused, rotationSeconds]);

  function onPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (campaigns.length < 2 || !event.isPrimary || (event.pointerType === "mouse" && event.button !== 0)) return;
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
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    setPaused(false);
  }

  function onTransitionEnd(event: React.TransitionEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget || event.propertyName !== "transform") return;
    if (position === 0 || position === campaigns.length + 1) {
      setRepositioning(true);
      setPosition(position === 0 ? campaigns.length : 1);
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => setRepositioning(false));
      });
    }
  }

  if (!campaigns.length) return null;
  return <section
    className={`cm-ad-slots cm-ad-slots--${placement}`}
    aria-label={`Sponsored ${placement.replaceAll("_", " ")}`}
    aria-roledescription="carousel"
    onMouseEnter={() => setPaused(true)}
    onMouseLeave={() => setPaused(false)}
    onFocusCapture={() => setPaused(true)}
    onBlurCapture={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setPaused(false);
    }}
  >
    <div
      className="cm-ad-slots-stage"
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
        className={`cm-ad-slots-track${dragging ? " is-dragging" : ""}${repositioning ? " is-repositioning" : ""}`}
        style={{ transform: `translate3d(calc(-${trackPercent}% + ${dragOffset}px), 0, 0)` }}
        onTransitionEnd={onTransitionEnd}
      >
        {carouselSlides.map((campaign, index) => {
          const clone = campaigns.length > 1 && (index === 0 || index === carouselSlides.length - 1);
          const logicalIndex = promotionSlideIndex(index, campaigns.length, clone);
          const isActive = !clone && logicalIndex === active;
          return <article
            key={`${clone ? `clone-${index}` : "slide"}-${campaign.id}`}
            className="cm-ad-slots-slide"
            role="group"
            aria-roledescription="slide"
            aria-label={`${logicalIndex + 1} of ${campaigns.length}`}
            aria-hidden={!isActive}
          >
            {renderCampaign(campaign, isActive ? 0 : -1)}
          </article>;
        })}
      </div>
    </div>
  </section>;
}
