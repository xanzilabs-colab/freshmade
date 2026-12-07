"use client";

import Image from "next/image";
import Link from "next/link";
import { useRef, useState } from "react";

export type MarketPromotion = {
  id: string;
  name: string;
  vendorName: string;
  vendorSlug: string;
  valueLabel: string;
  image: string | null;
};

type BannerContent = {
  id: string;
  eyebrow: string;
  title: string;
  description: string;
  image: string;
  href: string;
  variant: "green" | "orange";
};

const FALLBACK_BANNERS: BannerContent[] = [
  {
    id: "local-favourites",
    eyebrow: "FRESH FROM YOUR NEIGHBOURHOOD",
    title: "Good food, made close.",
    description: "Meet the cooks, bakers and growers around you.",
    image: "https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=400&q=80",
    href: "#market-results",
    variant: "green",
  },
  {
    id: "discover-local",
    eyebrow: "MADE HERE, FOR YOU",
    title: "Find your new favourite.",
    description: "Explore fresh menus from local shops.",
    image: "https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=400&q=80",
    href: "#market-results",
    variant: "orange",
  },
];

function promotionBanner(promotion: MarketPromotion, index: number): BannerContent {
  return {
    id: promotion.id,
    eyebrow: `LOCAL OFFER · ${promotion.vendorName}`,
    title: promotion.name,
    description: `${promotion.valueLabel} on selected menu items.`,
    image: promotion.image ?? FALLBACK_BANNERS[index % FALLBACK_BANNERS.length].image,
    href: `/v/${promotion.vendorSlug}`,
    variant: index % 2 === 0 ? "green" : "orange",
  };
}

function PromotionBanner({ banner }: { banner: BannerContent }) {
  return <article className={`cm-promo-banner cm-promo-banner--${banner.variant}`}>
    <div className="cm-promo-copy">
      <span className="cm-promo-eyebrow">{banner.eyebrow}</span>
      <h2>{banner.title}</h2>
      <p>{banner.description}</p>
      <Link className="cm-promo-cta" href={banner.href}>{banner.href.startsWith("/v/") ? "Shop offer" : "Explore local food"} <span aria-hidden>→</span></Link>
    </div>
    <Image className="cm-promo-image" src={banner.image} alt="" width={148} height={148} unoptimized />
  </article>;
}

export function PromotionBanners({ promotions }: { promotions: MarketPromotion[] }) {
  const railRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const content = [
    ...promotions.slice(0, 2).map(promotionBanner),
    ...FALLBACK_BANNERS,
  ].slice(0, 2);

  return <section className="cm-promo-section" aria-label="Local offers and highlights">
    <div className="cm-promo-rail" ref={railRef} onScroll={(event) => {
      const rail = event.currentTarget;
      setActive(Math.min(1, Math.round(rail.scrollLeft / Math.max(1, rail.scrollWidth / content.length))));
    }}>
      {content.map((banner) => <PromotionBanner key={banner.id} banner={banner} />)}
    </div>
    <div className="cm-promo-dots" aria-hidden="true">
      {content.map((banner, index) => <i key={banner.id} className={index === active ? "is-active" : ""} />)}
    </div>
  </section>;
}
