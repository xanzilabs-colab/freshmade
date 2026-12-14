"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { zar } from "@/lib/money";
import { CustomerHeader } from "./customer-header";
import { MarketLoadingSkeleton } from "./customer-loading-skeletons";
import { PromotionBanners } from "./promotion-banners";
import { AdCampaignSlots } from "./ad-campaign-slots";
import { PromotionTag } from "./promotion-tag";
import { CategoryIcon, MarketCategoryIllustration } from "@/components/category-icon";
import { useCart } from "./cart-store";
import { cachedFetch, peekCachedJson } from "@/lib/client-read-cache";
import { HighVolumeNotice } from "./high-volume-notice";
import { useRealtimeRefresh } from "@/lib/realtime/use-realtime-refresh";

type Product = {
  id: string;
  name: string;
  description: string | null;
  menu_category: string;
  price_cents: number;
  prep_minutes: number;
  ready_now: boolean;
  is_available: boolean;
  image: string | null;
  promotionLabel: string | null;
  order_count: number;
};

type Vendor = {
  id: string;
  slug: string;
  business_name: string;
  description: string | null;
  public_area_label: string | null;
  logo: string | null;
  cover: string | null;
  is_demo: boolean;
  is_open: boolean;
  high_volume: boolean;
  capacity_reached: boolean;
  accepts_delivery: boolean;
  accepts_collection: boolean;
  promotionLabel: string | null;
  category: { id: string; name: string; parent_id: string | null } | null;
  products: Product[];
};

type Category = { id: string; slug: string; name: string; parent_id: string | null; categoryIds?: string[] };
type MarketFilter = "all" | "offers";
const MARKET_CACHE_POLICY = { maxAgeMs: 60_000, staleWhileRevalidateMs: 120_000 };
const MARKET_REALTIME_TABLES = ["vendors", "products", "product_images"] as const;
const CATEGORY_PUDDLES = [
  "M23 9C34 1 45 11 57 8C72 5 74 20 90 25C101 31 93 43 96 54C101 71 85 69 75 79C65 91 53 78 40 85C25 94 21 78 10 73C-3 66 11 52 5 41C-1 27 14 24 23 9Z",
  "M31 8C44 11 52 1 66 8C78 15 91 12 93 28C94 39 102 51 91 60C80 68 86 84 68 83C55 81 47 93 33 85C23 77 6 85 6 67C7 56-2 47 8 36C18 28 14 8 31 8Z",
  "M19 15C31 4 41 13 53 8C69 0 76 17 86 21C101 27 90 41 95 51C103 66 90 78 76 77C63 76 60 91 45 87C33 83 15 90 11 75C8 63-1 55 8 45C15 36 8 24 19 15Z",
] as const;
const CATEGORY_PUDDLE_COLORS = ["#ffe3a3", "#ffd0bd", "#f7dcb4", "#cfe8b8", "#c4e4f5", "#f9d1a6", "#ffdcae", "#e9cfc0", "#ffe08a", "#efd9ad", "#fff0b3", "#c9e6e8", "#dcebb5", "#f8cfe0", "#ded5f6"];

function categoryPuddle(index: number, selected: boolean) {
  const color = CATEGORY_PUDDLE_COLORS[index % CATEGORY_PUDDLE_COLORS.length];
  const shape = CATEGORY_PUDDLES[index % CATEGORY_PUDDLES.length];
  const stroke = selected ? ' stroke="#d07a5c" stroke-width="2.2" stroke-linejoin="round"' : "";
  const dotX = index % 2 ? 95 : 6;
  const dotY = index % 2 ? 82 : 87;
  const id = `puddle-${index}`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 -4 108 102" preserveAspectRatio="none">
    <path d="${shape}" fill="${color}"${stroke}/>
    <circle cx="${dotX}" cy="${dotY}" r="4" fill="${color}" opacity=".82"/>
  </svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

function ProductCard({ product, vendor }: { product: Product; vendor: Vendor }) {
  const cart = useCart();
  return     <button type="button" className="cm-dish-card" onClick={() => cart.openOptions(product.id)} disabled={!vendor.is_open || !product.is_available}>
    <div className="cm-dish-image">
      {product.image
        ? <Image src={product.image} alt="" fill sizes="(max-width: 639px) 42vw, (max-width: 1023px) 25vw, 220px" unoptimized />
        : <CategoryIcon name={vendor.category?.name} className="h-10 w-10" />}
      {product.promotionLabel && <PromotionTag label={product.promotionLabel} />}
      {!vendor.is_open && <span className="cm-dish-closed-overlay">Shop closed</span>}
    </div>
    <strong>{product.name}</strong>
    <span className="cm-dish-meta"><b>{zar(product.price_cents)}</b> · {vendor.business_name}</span>
    <span className="cm-dish-location">{!product.is_available ? "Currently unavailable" : vendor.public_area_label ?? "Lebowakgomo"}</span>
    {vendor.high_volume && <HighVolumeNotice />}
  </button>;
};

function PopularNearCarousel({
  items,
  onSeeAll,
}: {
  items: { product: Product; vendor: Vendor }[];
  onSeeAll: () => void;
}) {
  const cart = useCart();
  const railRef = useRef<HTMLDivElement | null>(null);
  const goToRef = useRef<(index: number, smooth?: boolean) => void>(() => {});
  const activeIndexRef = useRef(0);
  const draggingRef = useRef(false);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    const rail = railRef.current;
    if (!rail || items.length === 0) return;

    const midpoint = items.length;
    const slots = Array.from(rail.children) as HTMLElement[];
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    let settleTimer = 0;

    const leftFor = (index: number) => slots[index].offsetLeft - slots[0].offsetLeft;
    const goTo = (index: number, smooth = true) => {
      rail.scrollTo({ left: leftFor(index), behavior: smooth && !reducedMotion ? "smooth" : "auto" });
    };
    const paint = () => {
      const width = slots[0]?.offsetWidth;
      if (!width) return;
      const position = rail.scrollLeft / width;
      slots.forEach((slot, index) => {
        const offset = index - position;
        const focus = Math.max(0, 1 - Math.abs(offset));
        const card = slot.firstElementChild as HTMLElement | null;
        card?.style.setProperty("--focus", focus.toFixed(3));
        card?.style.setProperty("--side", Math.max(-1, Math.min(1, offset)).toFixed(3));
        slot.style.zIndex = String(Math.round(focus * 10));
      });
      const next = Math.max(0, Math.min(slots.length - 1, Math.round(position)));
      activeIndexRef.current = next;
      setActiveIndex(next);
    };
    const recentre = () => {
      if (draggingRef.current) return;
      const width = slots[0]?.offsetWidth;
      if (!width) return;
      const current = Math.max(0, Math.min(slots.length - 1, Math.round(rail.scrollLeft / width)));
      const home = midpoint + (current % items.length);
      if (home !== current) {
        goTo(home, false);
        paint();
      }
    };
    const queueRecentre = () => {
      window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(recentre, 160);
    };
    const onScroll = () => {
      if (!frame) {
        frame = window.requestAnimationFrame(() => {
          frame = 0;
          paint();
        });
      }
      queueRecentre();
    };
    const onPointerUp = () => {
      draggingRef.current = false;
      queueRecentre();
    };
    const onPointerDown = () => {
      draggingRef.current = true;
    };
    const onResize = () => {
      goTo(activeIndexRef.current, false);
      paint();
    };

    goToRef.current = goTo;
    rail.addEventListener("scroll", onScroll, { passive: true });
    rail.addEventListener("pointerdown", onPointerDown, { passive: true });
    window.addEventListener("pointerup", onPointerUp, { passive: true });
    window.addEventListener("pointercancel", onPointerUp, { passive: true });
    window.addEventListener("resize", onResize);
    frame = window.requestAnimationFrame(() => {
      frame = 0;
      goTo(midpoint, false);
      paint();
    });

    return () => {
      rail.removeEventListener("scroll", onScroll);
      rail.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
      window.removeEventListener("resize", onResize);
      window.cancelAnimationFrame(frame);
      window.clearTimeout(settleTimer);
    };
  }, [items]);

  const midpoint = items.length;
  const openProduct = (index: number, productId: string) => {
    if (index !== activeIndexRef.current) {
      goToRef.current(index);
      return;
    }
    cart.openOptions(productId);
  };
  return <section className="cm-section cm-market-popular" aria-labelledby="cm-market-popular-title">
    <div className="cm-market-popular-heading">
      <h2 id="cm-market-popular-title">Popular near you</h2>
      <button type="button" onClick={onSeeAll}>See all</button>
    </div>
    <div className="cm-market-popular-rail" ref={railRef} aria-label="Popular dishes" aria-roledescription="carousel">
      {Array.from({ length: items.length * 5 }, (_, index) => {
        const { product, vendor } = items[index % items.length];
        const unavailable = !vendor.is_open || !product.is_available;
        return <div
          className="cm-market-popular-slot"
          key={`${index}-${product.id}`}
          role="group"
          aria-roledescription="slide"
          aria-label={`${(index % items.length) + 1} of ${items.length}: ${product.name}`}
          aria-hidden={index !== activeIndex}
        >
          <article className="cm-market-popular-card">
            <div className="cm-market-popular-media">
              <button type="button" className={`cm-market-popular-photo ${product.image ? "" : "is-empty"}`} onClick={() => openProduct(index, product.id)} disabled={unavailable} tabIndex={index === activeIndex ? 0 : -1} aria-label={`Choose ${product.name}`}>
                <CategoryIcon name={vendor.category?.name} className="h-14 w-14" />
                {product.image
                  ? <Image src={product.image} alt="" width={600} height={600} sizes="(max-width: 480px) 42vw, 160px" unoptimized loading="lazy" decoding="async" onError={(event) => { event.currentTarget.style.display = "none"; }} />
                  : null}
                <span className="cm-promotion-tag cm-market-popular-prep">{product.ready_now ? "Ready now" : `${product.prep_minutes} min`}</span>
                <span className="cm-market-popular-price">{zar(product.price_cents)}</span>
                {unavailable && <span className="cm-market-popular-unavailable">{vendor.is_open ? "Currently unavailable" : "Shop closed"}</span>}
              </button>
            </div>
            <button type="button" className="cm-market-popular-info" onClick={() => openProduct(index, product.id)} disabled={unavailable} tabIndex={index === activeIndex ? 0 : -1}>
              <strong>{product.name}</strong>
              <span>{product.description || vendor.business_name}</span>
            </button>
          </article>
        </div>;
      })}
    </div>
    <div className="cm-market-popular-dots" aria-label="Choose a popular dish">
      {items.map(({ product }, index) => <button
        key={product.id}
        type="button"
        aria-label={`Show ${product.name}`}
        aria-current={index === activeIndex % items.length}
        onClick={() => goToRef.current(midpoint + index)}
      />)}
    </div>
  </section>;
}

function VendorCard({ vendor }: { vendor: Vendor }) {
  const initials = vendor.business_name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]).join("").toUpperCase();
  const status = [vendor.is_open ? "Open now" : "Closed now", vendor.accepts_delivery ? "Delivery" : null, vendor.accepts_collection ? "Pickup" : null].filter(Boolean).join(" · ");
  return <article className="cm-vendor-card cm-vendor-card--featured">
    <Link href={`/v/${vendor.slug}`} aria-label={`Open ${vendor.business_name}`}>
      <div className="cm-vendor-photo cm-featured-cover">
        {vendor.cover ? <Image src={vendor.cover} alt="" fill sizes="(max-width: 639px) 300px, 320px" unoptimized /> : <CategoryIcon name={vendor.category?.name} className="h-14 w-14" />}
        {vendor.promotionLabel && <PromotionTag label={vendor.promotionLabel} />}
        <span className="cm-featured-scrim" aria-hidden="true" />
        <span className="cm-featured-status">
          <i className={vendor.is_open ? "is-open" : "is-closed"} />
          {status}
        </span>
        <span className="cm-featured-identity">
          {vendor.logo
            ? <Image src={vendor.logo} alt="" width={40} height={40} unoptimized className="cm-featured-logo" />
            : <span className="cm-featured-logo cm-featured-initials">{initials}</span>}
          <div className="cm-featured-title">
            <h3>{vendor.business_name}</h3>
            <p>{vendor.category?.name ?? "Local favourite"} · {vendor.public_area_label ?? "Lebowakgomo"}</p>
          </div>
          <span className="cm-featured-new" aria-label="New store">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M2 21h4V9H2zm20-11a2 2 0 0 0-2-2h-6.3l1-4.6v-.3a1.5 1.5 0 0 0-.4-1L13.2 1 7.6 6.6A2 2 0 0 0 7 8v11a2 2 0 0 0 2 2h9a2 2 0 0 0 1.8-1.2l3-7A2 2 0 0 0 23 12z"/></svg>
            New
          </span>
        </span>
      </div>
      {vendor.products.length > 0 && <div className="cm-featured-items">
        {vendor.products.slice(0, 3).map((product) => <span key={product.id} className="cm-featured-item">
          <span className="cm-featured-item-image">
            {product.image
              ? <Image src={product.image} alt="" fill sizes="92px" unoptimized />
              : <CategoryIcon name={vendor.category?.name} className="h-8 w-8" />}
          </span>
          <b>{product.name}</b>
          <strong>{zar(product.price_cents)}</strong>
        </span>)}
      </div>}
    </Link>
    <button type="button" className="cm-featured-heart" aria-label={`Save ${vendor.business_name}`} aria-pressed="false" onClick={(event) => {
      event.preventDefault();
      const next = event.currentTarget.getAttribute("aria-pressed") !== "true";
      event.currentTarget.setAttribute("aria-pressed", String(next));
    }}>
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><path d="M12 20.5s-8-4.7-8-10.5a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 5.8-8 10.5-8 10.5z"/></svg>
    </button>
  </article>;
}

function CategoryRail({
  items,
  selected,
  compact = false,
  onSelect,
}: {
  items: Category[];
  selected: string[];
  compact?: boolean;
  onSelect: (name: string) => void;
}) {
  return <nav className={`cm-categories ${compact ? "is-compact" : ""}`} aria-label="Food categories">
    {items.map((item, index) => {
      const active = selected.includes(item.name);
      return compact
        ? <button key={item.slug} type="button" className={`cm-category-pill ${active ? "is-active" : ""}`} style={{ backgroundColor: CATEGORY_PUDDLE_COLORS[index % CATEGORY_PUDDLE_COLORS.length] }} aria-pressed={active} onClick={() => onSelect(item.name)}>
          <MarketCategoryIllustration name={item.name} />{item.name}
        </button>
        : <button key={item.slug} type="button" className={`cm-category-card ${active ? "is-active" : ""}`} aria-pressed={active} onClick={() => onSelect(item.name)}>
        <span className="cm-category-puddle" style={{ backgroundImage: categoryPuddle(index, active) }}><MarketCategoryIllustration name={item.name} className="cm-category-image" /></span>
          <span>{item.name}</span>
        </button>;
    })}
  </nav>;
}

type SearchItem = { product: Product; vendor: Vendor };

function SearchSheet({
  categories,
  popularItemsAvailable,
  selectedCategories,
  onSelectCategory,
  items,
  query,
  onQueryChange,
  onClose,
  closing,
}: {
  categories: Category[];
  popularItemsAvailable: boolean;
  selectedCategories: string[];
  onSelectCategory: (category: string) => void;
  items: SearchItem[];
  query: string;
  onQueryChange: (query: string) => void;
  onClose: () => void;
  closing: boolean;
}) {
  return <section className={`cm-search-overlay ${closing ? "is-closing" : ""}`} role="dialog" aria-modal="true" aria-label="Search local menus">
    <div className="cm-search-toolbar">
      <label className="cm-search-field">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.5 4.5" /></svg>
        <input autoFocus type="search" value={query} onChange={(event) => onQueryChange(event.target.value)} placeholder="Search food, shops or categories" aria-label="Search food, shops or categories" />
        {query && <button type="button" aria-label="Clear search" onClick={() => onQueryChange("")}>×</button>}
      </label>
      <button className="cm-search-cancel" type="button" onClick={onClose}>Cancel</button>
    </div>
    <div className="cm-search-content">
      <section className="cm-search-browse">
        <h2>Browse</h2>
        <div className="cm-search-category-list" aria-label="Browse food categories">
          {categories.map((item) => (
            <button key={item.slug} type="button" className={`cm-search-category ${selectedCategories.includes(item.name) ? "is-active" : ""}`} aria-pressed={selectedCategories.includes(item.name)} onClick={() => onSelectCategory(item.name)}>
              <CategoryIcon name={item.name} className="h-4 w-4" />{item.name}
            </button>
          ))}
        </div>
      </section>
      <section className="cm-search-popular">
        <div className="cm-search-heading">
          <div><h2>{query ? "Search results" : popularItemsAvailable ? "Popular right now" : "Menu items"}</h2><p>{query ? "Matching dishes from local menus" : popularItemsAvailable ? "Top sellers from completed orders" : "Popularity data could not load; showing menu items."}</p></div>
          <span>{items.length}</span>
        </div>
        {items.length ? <div className="cm-search-results">
          {items.map(({ product, vendor }) => (
            <Link className="cm-search-product" href={`/v/${vendor.slug}/i/${product.id}`} key={product.id}>
              <span className="cm-search-product-image">
                {product.image ? <Image src={product.image} alt="" fill sizes="76px" unoptimized /> : <CategoryIcon name={vendor.category?.name} className="h-8 w-8" />}
              </span>
              <span className="cm-search-product-info">
                <strong>{product.name}</strong>
                <span className="cm-search-product-description">{product.description || vendor.business_name}</span>
                <small>{vendor.business_name} · {vendor.category?.name ?? "Local favourite"}</small>
                {product.order_count > 0 && <small className="cm-search-product-popularity">{product.order_count} sold</small>}
              </span>
              <span className="cm-search-product-price">{zar(product.price_cents)}</span>
            </Link>
          ))}
        </div> : <div className="cm-search-empty"><CategoryIcon name="All" className="h-7 w-7" /><p>{query ? "No matching menu items. Try another search or category." : "No completed menu sales to rank yet."}</p></div>}
      </section>
    </div>
  </section>;
}

export function MarketHome() {
  const cachedMarket = peekCachedJson<{ vendors?: Vendor[]; categories?: Category[]; popularItemsAvailable?: boolean }>("/api/market", MARKET_CACHE_POLICY);
  const [vendors, setVendors] = useState<Vendor[]>(cachedMarket?.vendors ?? []);
  const [categories, setCategories] = useState<Category[]>(cachedMarket?.categories ?? []);
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [area, setArea] = useState("Lebowakgomo");
  const [filter, setFilter] = useState<MarketFilter>("all");
  const [loading, setLoading] = useState(!cachedMarket);
  const [loadError, setLoadError] = useState("");
  const [reloadCount, setReloadCount] = useState(0);
  const [popularItemsAvailable, setPopularItemsAvailable] = useState(cachedMarket?.popularItemsAvailable ?? false);
  const [searchSheet, setSearchSheet] = useState<"closed" | "open" | "closing">("closed");
  const [categoryDockVisible, setCategoryDockVisible] = useState(false);
  const [headerScrolled, setHeaderScrolled] = useState(false);
  const categoryRowRef = useRef<HTMLDivElement | null>(null);
  const categoryDockRef = useRef<HTMLDivElement | null>(null);
  const categoryDockVisibleRef = useRef(false);
  const closeTimer = useRef<number | null>(null);
  const refreshMarket = useCallback(() => setReloadCount((count) => count + 1), []);
  useRealtimeRefresh({
    channelName: "market-catalog",
    table: MARKET_REALTIME_TABLES,
    onChange: refreshMarket,
    enabled: Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY),
  });
  const toggleCategory = useCallback((name: string) => {
    setSelectedCategories((current) => current.includes(name)
      ? current.filter((categoryName) => categoryName !== name)
      : [...current, name]);
  }, []);
  const toggleMenuCategory = useCallback((name: string) => {
    const shouldScrollToResults = window.scrollY > 260;
    toggleCategory(name);
    if (shouldScrollToResults) {
      const results = document.getElementById("market-results");
      if (results) window.scrollTo({
        top: results.getBoundingClientRect().top + window.scrollY - 120,
        behavior: "smooth",
      });
    }
  }, [toggleCategory]);

  const openSearch = useCallback(() => {
    if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
    setSearchSheet("open");
  }, []);

  const closeSearch = useCallback(() => {
    if (searchSheet !== "open") return;
    setSearchSheet("closing");
    closeTimer.current = window.setTimeout(() => {
      setSearchSheet("closed");
      setQuery("");
      closeTimer.current = null;
    }, 320);
  }, [searchSheet]);

  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("search") === "1") {
      openSearch();
      url.searchParams.delete("search");
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    }
  }, [openSearch]);

  useEffect(() => {
    if (searchSheet === "closed") return;
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = oldOverflow; };
  }, [searchSheet]);

  useEffect(() => {
    if (searchSheet === "closed") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeSearch();
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [closeSearch, searchSheet]);

  useEffect(() => {
    const header = document.querySelector<HTMLElement>(".cm-home .cm-topbar");
    const row = categoryRowRef.current;
    const dock = categoryDockRef.current;
    const syncStickyOffset = () => {
      const headerHeight = header?.getBoundingClientRect().height;
      if (headerHeight !== undefined) {
        dock?.style.setProperty("--cm-sticky-top", `${headerHeight}px`);
      }
    };
    const updateDockState = () => {
      setHeaderScrolled(window.scrollY > 10);
      const bottom = row?.getBoundingClientRect().bottom;
      const headerHeight = header?.getBoundingClientRect().height ?? 60;
      const nextVisible = bottom !== undefined && bottom < headerHeight + 4;
      if (categoryDockVisibleRef.current === nextVisible) return;
      const wasVisible = categoryDockVisibleRef.current;
      categoryDockVisibleRef.current = nextVisible;
      setCategoryDockVisible(nextVisible);
      if (wasVisible && !nextVisible && row && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        const categoryRail = row.querySelector<HTMLElement>(".cm-categories");
        if (!categoryRail) return;
        for (const animation of categoryRail.getAnimations()) animation.cancel();
        categoryRail.animate([
          { transform: "translate3d(0,-7px,0) scale(.985)", opacity: 0.9 },
          { transform: "translate3d(0,3px,0) scale(1.01)", opacity: 1, offset: 0.58 },
          { transform: "translate3d(0,-1px,0) scale(1.002)", offset: 0.82 },
          { transform: "translate3d(0,0,0) scale(1)", opacity: 1 },
        ], { duration: 620, easing: "cubic-bezier(.22,1,.36,1)" });
      }
    };
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        updateDockState();
      });
    };
    syncStickyOffset();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", syncStickyOffset);
    window.addEventListener("resize", updateDockState);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => {
      syncStickyOffset();
      updateDockState();
    });
    if (header) observer?.observe(header);
    if (row) observer?.observe(row);
    updateDockState();
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", syncStickyOffset);
      window.removeEventListener("resize", updateDockState);
      window.cancelAnimationFrame(frame);
      observer?.disconnect();
    };
  }, []);

  useEffect(() => () => {
    if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
  }, []);

  useEffect(() => {
    let active = true;
    const load = async (lat?: number, lng?: number, savedLabel?: string, isCurrentLocation?: boolean, accuracy?: number) => {
      try {
        if (lat !== undefined && lng !== undefined) {
          try { localStorage.setItem("freshamade-location", JSON.stringify({ lat, lng, accuracy, label: savedLabel, isCurrentLocation })); } catch { /* Location storage is optional. */ }
        }
        const params = lat !== undefined && lng !== undefined
          ? `?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`
          : "";
        const result = await cachedFetch(`/api/market${params}`, { cache: "no-store" }, MARKET_CACHE_POLICY);
        if (!result.ok) {
          const errorBody = await result.json().catch(() => null) as { error?: string } | null;
          throw new Error(errorBody?.error ?? "Could not load local shops.");
        }
        const body = await result.json() as { vendors: Vendor[]; categories?: Category[]; area?: string; popularItemsAvailable?: boolean };
        if (active) {
          setLoadError("");
          setVendors(body.vendors);
          setCategories(body.categories ?? []);
          setPopularItemsAvailable(body.popularItemsAvailable ?? true);
          setArea(savedLabel ?? body.area ?? (lat !== undefined && lng !== undefined ? "Near you" : "Lebowakgomo"));
        }
      } catch (reason) {
        if (active) {
          setVendors([]);
          setPopularItemsAvailable(false);
          setLoadError(reason instanceof Error ? reason.message : "Could not load local shops. Check your connection and try again.");
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    const onLocationUpdated = (event: Event) => {
      const { lat, lng, accuracy, label, isCurrentLocation } = (event as CustomEvent<{ lat: number; lng: number; accuracy?: number; label?: string; isCurrentLocation?: boolean }>).detail;
      if (Number.isFinite(lat) && Number.isFinite(lng)) void load(lat, lng, label, isCurrentLocation, accuracy);
    };
    let savedLocation: { lat: number; lng: number; accuracy?: number; label?: string; isCurrentLocation?: boolean } | null = null;
    try {
      const stored = JSON.parse(localStorage.getItem("freshamade-location") ?? "null") as { lat?: number; lng?: number; accuracy?: number; label?: string; isCurrentLocation?: boolean } | null;
      if (stored && Number.isFinite(stored.lat) && Number.isFinite(stored.lng)) {
        savedLocation = { lat: stored.lat as number, lng: stored.lng as number, accuracy: stored.accuracy, label: stored.label, isCurrentLocation: stored.isCurrentLocation };
      }
    } catch { /* Location storage is optional. */ }
    window.addEventListener("freshmade:location-updated", onLocationUpdated);
    if (savedLocation) void load(savedLocation.lat, savedLocation.lng, savedLocation.label, savedLocation.isCurrentLocation, savedLocation.accuracy);
    else void load();
    return () => {
      active = false;
      window.removeEventListener("freshmade:location-updated", onLocationUpdated);
    };
  }, [reloadCount]);

  const matchesSelectedCategories = useCallback((vendor: Vendor) => selectedCategories.length === 0 || selectedCategories.some((name) => {
    const selectedCategory = categories.find((item) => item.name === name);
    return vendor.category?.name === name
      || Boolean(selectedCategory?.categoryIds?.includes(vendor.category?.id ?? ""))
      || Boolean(selectedCategory && vendor.category?.parent_id === selectedCategory.id);
  }), [categories, selectedCategories]);
  const visible = useMemo(() => vendors.filter((vendor) => {
    const matchesCategory = matchesSelectedCategories(vendor);
    const matchesOffer = filter === "all" || Boolean(vendor.promotionLabel);
    const text = `${vendor.business_name} ${vendor.description ?? ""} ${vendor.products.map((item) => `${item.name} ${item.description ?? ""}`).join(" ")} ${vendor.category?.name ?? ""} ${vendor.promotionLabel ?? ""}`.toLowerCase();
    return matchesCategory && matchesOffer && text.includes(query.trim().toLowerCase());
  }), [filter, matchesSelectedCategories, query, vendors]);

  const browseCategories = categories;
  const categoryItems = browseCategories;
  const searchItems = useMemo(() => vendors.flatMap((vendor) => vendor.products.map((product) => ({ product, vendor })))
    .filter(({ product, vendor }) => {
      const searchText = `${product.name} ${product.description ?? ""} ${vendor.business_name} ${vendor.description ?? ""} ${vendor.category?.name ?? ""}`.toLowerCase();
      return matchesSelectedCategories(vendor)
        && (query.trim() !== "" || !popularItemsAvailable || product.order_count > 0)
        && searchText.includes(query.trim().toLowerCase());
    })
    .sort((a, b) => (b.product.order_count ?? 0) - (a.product.order_count ?? 0) || a.product.name.localeCompare(b.product.name))
    .slice(0, 40), [matchesSelectedCategories, popularItemsAvailable, query, vendors]);
  const dishes = useMemo(() => visible.flatMap((vendor) => vendor.products.slice(0, 3).map((product) => ({ product, vendor }))), [visible]);
  const categoryMatches = useCallback((vendor: Vendor, names: string[]) => {
    const categoryIds = categories.filter((category) => names.includes(category.name)).flatMap((category) => category.categoryIds ?? []);
    return names.includes(vendor.category?.name ?? "")
      || categoryIds.includes(vendor.category?.id ?? "")
      || Boolean(vendor.category?.parent_id && categoryIds.includes(vendor.category.parent_id));
  }, [categories]);
  const categoryProducts = useCallback((names: string[], limit: number) => visible.flatMap((vendor) => {
    if (!categoryMatches(vendor, names)) return [];
    return vendor.products.map((product) => ({ product, vendor }));
  }).sort((a, b) => b.product.order_count - a.product.order_count).slice(0, limit), [categoryMatches, visible]);
  const popularItems = useMemo(() => visible.flatMap((vendor) => vendor.products.map((product) => ({ product, vendor })))
    .sort((a, b) => b.product.order_count - a.product.order_count || a.product.name.localeCompare(b.product.name))
    .slice(0, 10), [visible]);
  const featuredStores = useMemo(() => visible
    .slice()
    .sort((a, b) => Number(b.is_open) - Number(a.is_open)
      || Number(Boolean(b.promotionLabel)) - Number(Boolean(a.promotionLabel))
      || b.products.reduce((sum, product) => sum + product.order_count, 0) - a.products.reduce((sum, product) => sum + product.order_count, 0))
    .slice(0, 7), [visible]);
  const kotaItems = useMemo(() => visible.flatMap((vendor) => {
    if (!categoryMatches(vendor, ["Kotas"])) return [];
    const product = [...vendor.products].sort((a, b) => b.order_count - a.order_count)[0];
    return product ? [{ product, vendor }] : [];
  }).sort((a, b) => b.product.order_count - a.product.order_count).slice(0, 20), [categoryMatches, visible]);
  const wingsItems = useMemo(() => categoryProducts(["Wings"], 10), [categoryProducts]);
  const freshBakeItems = useMemo(() => categoryProducts(["Baked"], 10), [categoryProducts]);
  const gardenItems = useMemo(() => categoryProducts(["Garden"], 10), [categoryProducts]);
  const drinkItems = useMemo(() => categoryProducts(["Drinks"], 10), [categoryProducts]);
  const platters = useMemo(() => visible.flatMap((vendor) => vendor.products
    .filter((product) => (product.menu_category ?? "").trim().toLowerCase() === "platters")
    .map((product) => ({ product, vendor })))
    .sort((a, b) => b.product.order_count - a.product.order_count)
    .slice(0, 30), [visible]);
  const combos = useMemo(() => visible.flatMap((vendor) => vendor.products
    .filter((product) => (product.menu_category ?? "").trim().toLowerCase() === "combos")
    .map((product) => ({ product, vendor })))
    .sort((a, b) => b.product.order_count - a.product.order_count)
    .slice(0, 30), [visible]);

  return <div className="customer-app cm-home">
    <CustomerHeader locationLabel={area} onOpenSearch={openSearch} compact={categoryDockVisible} scrolled={headerScrolled} />
    <div ref={categoryDockRef} className={`cm-category-dock ${categoryDockVisible ? "is-visible" : ""}`} aria-hidden={!categoryDockVisible}>
      <div className="cm-category-dock-inner">
        <CategoryRail items={categoryItems} selected={selectedCategories} compact onSelect={toggleCategory} />
      </div>
    </div>
    <main className="cm-page cm-home-page">
      <section className="cm-hero">
        <div>
          <h1>Good food, made <span>close to home.</span></h1>
        </div>
      </section>

      <section className="cm-home-services" aria-label="Explore FreshMade">
        <div className="cm-home-services-heading"><h2>What are you looking for?</h2><Link href="/browse">Browse all</Link></div>
        <div className="cm-home-services-rail">
          <Link href="/browse?category=food"><span>🍽️</span><strong>Food</strong><small>Meals, kotas & wings</small></Link>
          <Link href="/browse?category=spaza"><span>🛒</span><strong>Spaza & groceries</strong><small>Everyday essentials</small></Link>
          <Link href="/browse?category=alcohol"><span>🥤</span><strong>Alcohol</strong><small>Local liquor stores</small></Link>
          <Link href="/browse?category=hubbly"><span>💨</span><strong>Hubbly</strong><small>Devices & accessories</small></Link>
          <Link href="/browse?category=livestock"><span>🐔</span><strong>Live stock</strong><small>Local livestock vendors</small></Link>
          <Link href="/parcels"><span>📦</span><strong>Send a parcel</strong><small>Book local delivery</small></Link>
        </div>
      </section>

      <div ref={categoryRowRef} className="cm-category-row">
        <CategoryRail items={categoryItems} selected={selectedCategories} onSelect={toggleMenuCategory} />
      </div>
      <AdCampaignSlots placement="thin_strip" />

      <PromotionBanners />

      <div className="cm-filter-rail" role="group" aria-label="Filter shops">
        <button type="button" className={filter === "all" ? "is-active" : ""} aria-pressed={filter === "all"} onClick={() => { setFilter("all"); setSelectedCategories([]); }}>All local shops</button>
        <button type="button" className={filter === "offers" ? "is-active" : ""} aria-pressed={filter === "offers"} onClick={() => setFilter("offers")}>Current offers</button>
      </div>
      <AdCampaignSlots placement="mid_banner" />
      <AdCampaignSlots placement="sponsored_listing" />

      <div id="market-results">
        {loading ? <MarketLoadingSkeleton /> : loadError ? <section className="cm-empty-state" role="alert">
          <h2>Shops couldn’t load</h2><p>{loadError}</p><button type="button" className="cm-button cm-button--small" onClick={() => { setLoading(true); setReloadCount((count) => count + 1); }}>Try again</button>
        </section> : visible.length ? <>
          {popularItems.length > 0 && <PopularNearCarousel items={popularItems} onSeeAll={openSearch} />}
          {featuredStores.length > 0 && <section className="cm-section">
            <div className="cm-section-heading"><h2>Featured stores</h2><span>Near you</span></div>
            <div className="cm-vendor-rail">{featuredStores.map((vendor) => <VendorCard key={vendor.id} vendor={vendor} />)}</div>
          </section>}
          {kotaItems.length > 0 && <section className="cm-section">
            <div className="cm-section-heading"><h2>Kotas near you</h2><span>{kotaItems.length} local favourites</span></div>
            <div className="cm-dish-rail">{kotaItems.map(({ product, vendor }) => <ProductCard key={product.id} product={product} vendor={vendor} />)}</div>
          </section>}
          {platters.length > 0 && <section className="cm-section">
            <div className="cm-section-heading"><h2>Platters</h2><span>{platters.length} {platters.length === 1 ? "platter" : "platters"}</span></div>
            <div className="cm-dish-rail">{platters.map(({ product, vendor }) => <ProductCard key={product.id} product={product} vendor={vendor} />)}</div>
          </section>}
          {combos.length > 0 && <section className="cm-section">
            <div className="cm-section-heading"><h2>Combos</h2><span>{combos.length} {combos.length === 1 ? "combo" : "combos"}</span></div>
            <div className="cm-dish-rail">{combos.map(({ product, vendor }) => <ProductCard key={product.id} product={product} vendor={vendor} />)}</div>
          </section>}
          {dishes.length > 0 && <section className="cm-section">
            <div className="cm-section-heading"><h2>From local menus</h2><span>{dishes.length} dishes</span></div>
            <div className="cm-dish-rail">{dishes.map(({ product, vendor }) => <ProductCard key={product.id} product={product} vendor={vendor} />)}</div>
          </section>}
          {wingsItems.length > 0 && <section className="cm-section">
            <div className="cm-section-heading"><h2>Wings</h2><span>Flame-grilled favourites</span></div>
            <div className="cm-dish-rail">{wingsItems.map(({ product, vendor }) => <ProductCard key={product.id} product={product} vendor={vendor} />)}</div>
          </section>}
          {freshBakeItems.length > 0 && <section className="cm-section">
            <div className="cm-section-heading"><h2>Fresh Bakes</h2><span>Fresh from local bakers</span></div>
            <div className="cm-dish-rail">{freshBakeItems.map(({ product, vendor }) => <ProductCard key={product.id} product={product} vendor={vendor} />)}</div>
          </section>}
          {gardenItems.length > 0 && <section className="cm-section">
            <div className="cm-section-heading"><h2>Garden Fresh</h2><span>Fresh produce & plants</span></div>
            <div className="cm-dish-rail">{gardenItems.map(({ product, vendor }) => <ProductCard key={product.id} product={product} vendor={vendor} />)}</div>
          </section>}
          {drinkItems.length > 0 && <section className="cm-section">
            <div className="cm-section-heading"><h2>Drinks</h2><span>Cold drinks & refreshments</span></div>
            <div className="cm-dish-rail">{drinkItems.map(({ product, vendor }) => <ProductCard key={product.id} product={product} vendor={vendor} />)}</div>
          </section>}
          <section className="cm-section">
            <div className="cm-section-heading"><h2>{query ? "Matching stores" : "All stores"}</h2><span>{visible.length} {visible.length === 1 ? "store" : "stores"}</span></div>
            <div className="cm-vendor-grid">{visible.map((vendor) => <VendorCard key={vendor.id} vendor={vendor} />)}</div>
          </section>
        </> : <section className="cm-empty-state">
          <span className="cm-empty-icon"><CategoryIcon name="Hot Plates" className="h-8 w-8" /></span>
          <h2>{query || filter === "offers" ? "No matches just yet" : "Your local food spots are on their way"}</h2>
          <p>{query || filter === "offers" ? "Try another search or browse all local shops." : "Approved, open vendors will appear here when they are available in your area."}</p>
          {(query || filter === "offers") && <button type="button" className="cm-button cm-button--small" onClick={() => { setQuery(""); setFilter("all"); setSelectedCategories([]); }}>Show all shops</button>}
        </section>}
      </div>
    </main>
    {searchSheet !== "closed" && <SearchSheet
      categories={browseCategories}
      popularItemsAvailable={popularItemsAvailable}
      selectedCategories={selectedCategories}
      onSelectCategory={toggleCategory}
      items={searchItems}
      query={query}
      onQueryChange={setQuery}
      onClose={closeSearch}
      closing={searchSheet === "closing"}
    />}
  </div>;
}
