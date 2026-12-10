"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { zar } from "@/lib/money";
import { CustomerHeader } from "./customer-header";
import { PromotionBanners, type MarketPromotion } from "./promotion-banners";
import { PromotionTag } from "./promotion-tag";
import { CategoryIcon } from "@/components/category-icon";
import { useCart } from "./cart-store";
import { cachedFetch, peekCachedJson } from "@/lib/client-read-cache";
import { HighVolumeNotice } from "./high-volume-notice";

type Product = {
  id: string;
  name: string;
  description: string | null;
  menu_category: string;
  price_cents: number;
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
}

function CategoryRail({
  items,
  selected,
  compact = false,
  onSelect,
}: {
  items: Category[];
  selected: string;
  compact?: boolean;
  onSelect: (name: string) => void;
}) {
  const railRef = useRef<HTMLElement | null>(null);
  const indicatorRef = useRef<HTMLSpanElement | null>(null);
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const activeIndex = items.findIndex((item) => item.name === selected);

  useLayoutEffect(() => {
    const rail = railRef.current;
    const indicator = indicatorRef.current;
    const activeButton = buttonRefs.current[activeIndex];
    if (!rail || !indicator) return;
    if (!activeButton) {
      indicator.style.visibility = "hidden";
      return;
    }
    indicator.style.visibility = "visible";

    const updateIndicator = () => {
      const target = compact ? activeButton : activeButton.querySelector<HTMLElement>(".cm-category-icon");
      if (!target) return;
      const railRect = rail.getBoundingClientRect();
      const targetRect = target.getBoundingClientRect();
      indicator.style.left = `${targetRect.left - railRect.left + rail.scrollLeft}px`;
      indicator.style.top = `${targetRect.top - railRect.top + rail.scrollTop}px`;
      indicator.style.width = `${targetRect.width}px`;
      indicator.style.height = `${targetRect.height}px`;
    };

    updateIndicator();
    window.addEventListener("resize", updateIndicator);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(updateIndicator);
    observer?.observe(rail);
    observer?.observe(activeButton);
    return () => {
      window.removeEventListener("resize", updateIndicator);
      observer?.disconnect();
    };
  }, [activeIndex, compact, items]);

  return <nav ref={railRef} className={`cm-categories ${compact ? "is-compact" : ""}`} aria-label="Food categories">
    <span ref={indicatorRef} className={`cm-category-indicator ${compact ? "is-compact" : ""}`} aria-hidden="true" />
    {items.map((item, index) => (
      <button ref={(element) => { buttonRefs.current[index] = element; }} key={item.slug} type="button" className={`cm-category ${selected === item.name ? "is-active" : ""}`} aria-pressed={selected === item.name} onClick={() => onSelect(item.name)}>
        <span className="cm-category-icon"><CategoryIcon name={item.name} /></span><span>{item.name}</span>
      </button>
    ))}
  </nav>;
}

type SearchItem = { product: Product; vendor: Vendor };

function SearchSheet({
  categories,
  popularItemsAvailable,
  selectedCategory,
  onSelectCategory,
  items,
  query,
  onQueryChange,
  onClose,
  closing,
}: {
  categories: Category[];
  popularItemsAvailable: boolean;
  selectedCategory: string;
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
            <button key={item.slug} type="button" className={`cm-search-category ${selectedCategory === item.name ? "is-active" : ""}`} aria-pressed={selectedCategory === item.name} onClick={() => onSelectCategory(item.name)}>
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
  const cachedMarket = peekCachedJson<{ vendors?: Vendor[]; categories?: Category[]; promotions?: MarketPromotion[]; popularItemsAvailable?: boolean }>("/api/market", MARKET_CACHE_POLICY);
  const [vendors, setVendors] = useState<Vendor[]>(cachedMarket?.vendors ?? []);
  const [categories, setCategories] = useState<Category[]>(cachedMarket?.categories ?? []);
  const [promotions, setPromotions] = useState<MarketPromotion[]>(cachedMarket?.promotions ?? []);
  const [category, setCategory] = useState("All");
  const [query, setQuery] = useState("");
  const [area, setArea] = useState("Lebowakgomo");
  const [filter, setFilter] = useState<MarketFilter>("all");
  const [loading, setLoading] = useState(!cachedMarket);
  const [loadError, setLoadError] = useState("");
  const [reloadCount, setReloadCount] = useState(0);
  const [popularItemsAvailable, setPopularItemsAvailable] = useState(cachedMarket?.popularItemsAvailable ?? false);
  const [searchSheet, setSearchSheet] = useState<"closed" | "open" | "closing">("closed");
  const [categoryDockVisible, setCategoryDockVisible] = useState(false);
  const categoryRowRef = useRef<HTMLDivElement | null>(null);
  const categoryDockRef = useRef<HTMLDivElement | null>(null);
  const categoryDockVisibleRef = useRef(false);
  const closeTimer = useRef<number | null>(null);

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
    const load = async (lat?: number, lng?: number, savedLabel?: string) => {
      try {
        if (lat !== undefined && lng !== undefined) {
          try { localStorage.setItem("freshamade-location", JSON.stringify({ lat, lng, label: savedLabel })); } catch { /* Location storage is optional. */ }
        }
        const result = await cachedFetch("/api/market", {}, MARKET_CACHE_POLICY);
        if (!result.ok) {
          const errorBody = await result.json().catch(() => null) as { error?: string } | null;
          throw new Error(errorBody?.error ?? "Could not load local shops.");
        }
        const body = await result.json() as { vendors: Vendor[]; categories?: Category[]; area?: string; promotions?: MarketPromotion[]; popularItemsAvailable?: boolean };
        if (active) {
          setLoadError("");
          setVendors(body.vendors);
          setCategories(body.categories ?? []);
          setPromotions(body.promotions ?? []);
          setPopularItemsAvailable(body.popularItemsAvailable ?? true);
          setArea(savedLabel ?? body.area ?? (lat !== undefined && lng !== undefined ? "Near you" : "Lebowakgomo"));
        }
      } catch (reason) {
        if (active) {
          setVendors([]);
          setPromotions([]);
          setPopularItemsAvailable(false);
          setLoadError(reason instanceof Error ? reason.message : "Could not load local shops. Check your connection and try again.");
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    const onLocationUpdated = (event: Event) => {
      const { lat, lng, label } = (event as CustomEvent<{ lat: number; lng: number; label?: string }>).detail;
      if (Number.isFinite(lat) && Number.isFinite(lng)) void load(lat, lng, label);
    };
    let savedLocation: { lat: number; lng: number; label?: string } | null = null;
    try {
      const stored = JSON.parse(localStorage.getItem("freshamade-location") ?? "null") as { lat?: number; lng?: number; label?: string } | null;
      if (stored && Number.isFinite(stored.lat) && Number.isFinite(stored.lng)) {
        savedLocation = { lat: stored.lat as number, lng: stored.lng as number, label: stored.label };
      }
    } catch { /* Location storage is optional. */ }
    window.addEventListener("freshmade:location-updated", onLocationUpdated);
    if (savedLocation) void load(savedLocation.lat, savedLocation.lng, savedLocation.label);
    else void load();
    return () => {
      active = false;
      window.removeEventListener("freshmade:location-updated", onLocationUpdated);
    };
  }, [reloadCount]);

  const visible = useMemo(() => vendors.filter((vendor) => {
    const selectedCategory = categories.find((item) => item.name === category);
    const matchesCategory = category === "All"
      || vendor.category?.name === category
      || Boolean(selectedCategory?.categoryIds?.includes(vendor.category?.id ?? ""))
      || Boolean(selectedCategory && vendor.category?.parent_id === selectedCategory.id);
    const matchesOffer = filter === "all" || Boolean(vendor.promotionLabel);
    const text = `${vendor.business_name} ${vendor.description ?? ""} ${vendor.products.map((item) => `${item.name} ${item.description ?? ""}`).join(" ")} ${vendor.category?.name ?? ""} ${vendor.promotionLabel ?? ""}`.toLowerCase();
    return matchesCategory && matchesOffer && text.includes(query.trim().toLowerCase());
  }), [categories, category, filter, query, vendors]);

  const browseCategories = categories;
  const categoryItems = browseCategories;
  const searchItems = useMemo(() => vendors.flatMap((vendor) => vendor.products.map((product) => ({ product, vendor })))
    .filter(({ product, vendor }) => {
      const selectedCategory = categories.find((item) => item.name === category);
      const matchesCategory = category === "All"
        || vendor.category?.name === category
        || Boolean(selectedCategory?.categoryIds?.includes(vendor.category?.id ?? ""))
        || Boolean(selectedCategory && vendor.category?.parent_id === selectedCategory.id);
      const searchText = `${product.name} ${product.description ?? ""} ${vendor.business_name} ${vendor.description ?? ""} ${vendor.category?.name ?? ""}`.toLowerCase();
      return matchesCategory
        && (query.trim() !== "" || !popularItemsAvailable || product.order_count > 0)
        && searchText.includes(query.trim().toLowerCase());
    })
    .sort((a, b) => (b.product.order_count ?? 0) - (a.product.order_count ?? 0) || a.product.name.localeCompare(b.product.name))
    .slice(0, 40), [categories, category, popularItemsAvailable, query, vendors]);
  const dishes = useMemo(() => visible.flatMap((vendor) => vendor.products.slice(0, 3).map((product) => ({ product, vendor }))), [visible]);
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
    <CustomerHeader locationLabel={area} onOpenSearch={openSearch} />
    <div ref={categoryDockRef} className={`cm-category-dock ${categoryDockVisible ? "is-visible" : ""}`} aria-hidden={!categoryDockVisible}>
      <div className="cm-category-dock-inner">
        <CategoryRail items={categoryItems} selected={category} compact onSelect={setCategory} />
      </div>
    </div>
    <main className="cm-page cm-home-page">
      <section className="cm-hero">
        <div>
          <h1>Good food, made <span>close to home.</span></h1>
        </div>
      </section>

      <div ref={categoryRowRef} className="cm-category-row">
        <CategoryRail items={categoryItems} selected={category} onSelect={setCategory} />
      </div>

      <PromotionBanners promotions={promotions} />

      <div className="cm-filter-rail" role="group" aria-label="Filter shops">
        <button type="button" className={filter === "all" ? "is-active" : ""} aria-pressed={filter === "all"} onClick={() => { setFilter("all"); setCategory("All"); }}>All local shops</button>
        <button type="button" className={filter === "offers" ? "is-active" : ""} aria-pressed={filter === "offers"} onClick={() => setFilter("offers")}>Current offers</button>
      </div>

      <div id="market-results">
        {loading ? <div className="cm-vendor-grid">{[1, 2, 3].map((item) => <div key={item} className="cm-loading-card" />)}</div> : loadError ? <section className="cm-empty-state" role="alert">
          <h2>Shops couldn’t load</h2><p>{loadError}</p><button type="button" className="cm-button cm-button--small" onClick={() => { setLoading(true); setReloadCount((count) => count + 1); }}>Try again</button>
        </section> : visible.length ? <>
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
          <section className="cm-section">
            <div className="cm-section-heading"><h2>{query ? "Matching shops" : "Local shops"}</h2><span>{visible.length} {visible.length === 1 ? "shop" : "shops"}</span></div>
            <div className="cm-vendor-grid">{visible.map((vendor) => (
              <Link href={`/v/${vendor.slug}`} key={vendor.id} className="cm-vendor-card">
                <div className="cm-vendor-photo">
                  {vendor.cover ? <Image src={vendor.cover} alt="" fill sizes="(max-width: 639px) 100vw, (max-width: 1023px) 50vw, 25vw" unoptimized /> : <CategoryIcon name={vendor.category?.name} className="h-12 w-12" />}
                  {vendor.promotionLabel && <PromotionTag label={vendor.promotionLabel} />}
                  {vendor.logo && <Image src={vendor.logo} alt="" width={64} height={64} unoptimized className="cm-vendor-logo" />}
                </div>
                <div className="cm-vendor-heading"><h3>{vendor.business_name}</h3><span className={`cm-open-status ${vendor.is_open ? "is-open" : "is-closed"}`}>{vendor.is_open ? "Open now" : "Closed now"}</span></div>
                <p className="cm-vendor-subtitle"><CategoryIcon name={vendor.category?.name} className="mr-1 inline h-4 w-4 align-[-3px]" />{vendor.category?.name ?? "Local favourite"} · {vendor.public_area_label ?? "Lebowakgomo"}</p>
                <div className="cm-vendor-fulfilment" aria-label="Available order types">
                  {vendor.accepts_delivery && <span>Delivery</span>}
                  {vendor.accepts_collection && <span>Collection / pickup</span>}
                </div>
                {vendor.products.length > 0 && <div className="cm-vendor-menu-preview">{vendor.products.slice(0, 3).map((product) => <span key={product.id}>{product.name}<b>{zar(product.price_cents)}</b></span>)}</div>}
                {vendor.is_demo && <span className="cm-demo-note">Sample shop</span>}
              </Link>
            ))}</div>
          </section>
        </> : <section className="cm-empty-state">
          <span className="cm-empty-icon"><CategoryIcon name="Hot Plates" className="h-8 w-8" /></span>
          <h2>{query || filter === "offers" ? "No matches just yet" : "Your local food spots are on their way"}</h2>
          <p>{query || filter === "offers" ? "Try another search or browse all local shops." : "Approved, open vendors will appear here when they are available in your area."}</p>
          {(query || filter === "offers") && <button type="button" className="cm-button cm-button--small" onClick={() => { setQuery(""); setFilter("all"); setCategory("All"); }}>Show all shops</button>}
        </section>}
      </div>
    </main>
    {searchSheet !== "closed" && <SearchSheet
      categories={browseCategories}
      popularItemsAvailable={popularItemsAvailable}
      selectedCategory={category}
      onSelectCategory={setCategory}
      items={searchItems}
      query={query}
      onQueryChange={setQuery}
      onClose={closeSearch}
      closing={searchSheet === "closing"}
    />}
  </div>;
}
