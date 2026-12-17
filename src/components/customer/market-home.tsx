"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { zar } from "@/lib/money";
import { CustomerHeader } from "./customer-header";
import { PromotionBanners } from "./promotion-banners";
import { AdCampaignSlots } from "./ad-campaign-slots";
import { PromotionTag } from "./promotion-tag";
import { CategoryIcon, MarketCategoryIllustration } from "@/components/category-icon";
import { useCart } from "./cart-store";
import { cachedFetch, peekCachedJson } from "@/lib/client-read-cache";
import { Loader } from "@/components/ui/loader";
import { HighVolumeNotice } from "./high-volume-notice";
import { StockCount } from "./stock-count";
import { useRealtimeRefresh } from "@/lib/realtime/use-realtime-refresh";
import { ensureCustomerSession } from "@/lib/customer-session";
import { ShopCataloguePage } from "./shop-catalogue-page";
import {
  MARKETPLACE_SERVICES,
  type MarketplaceService,
  marketplaceCategoryIdsForSelection,
  marketplaceServiceById,
  marketplaceServiceCategoryIds,
  marketplaceServiceForCategory,
} from "@/lib/marketplace-services";
import {
  isAlcoholicProduct,
  productMatchesMarketplaceCategory,
  vendorMatchesMarketplaceCategory,
} from "@/lib/marketplace-product-categories";

type Product = {
  id: string;
  name: string;
  description: string | null;
  menu_category: string;
  price_cents: number;
  prep_minutes: number;
  ready_now: boolean;
  is_available: boolean;
  track_stock: boolean;
  stock_count: number | null;
  nearby_stock_count: number | null;
  catalogue_department_id: string | null;
  catalogue_department_name: string | null;
  catalogue_category_id: string | null;
  catalogue_category_name: string | null;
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
  is_checked_in: boolean;
  high_volume: boolean;
  capacity_reached: boolean;
  accepts_delivery: boolean;
  accepts_collection: boolean;
  minimum_order_cents: number;
  promotionLabel: string | null;
  category: { id: string; name: string; parent_id: string | null } | null;
  categories: { id: string; name: string; parent_id: string | null }[];
  products: Product[];
};

type Category = {
  id: string;
  slug: string;
  name: string;
  parent_id: string | null;
  categoryIds: string[];
  departments?: {
    id: string;
    slug: string;
    name: string;
    parent_id: string | null;
    subcategories?: {
      id: string;
      slug: string;
      name: string;
      parent_id: string | null;
      subcategories?: { id: string; slug: string; name: string; parent_id: string | null }[];
    }[];
  }[];
};
type MarketFilter = "all" | "offers";
const MARKET_CACHE_POLICY = { maxAgeMs: 60_000, staleWhileRevalidateMs: 120_000 };
const MARKET_REALTIME_TABLES = ["vendors", "products", "product_images"] as const;

function MarketplaceServiceIcon({ serviceId }: { serviceId: MarketplaceService["id"] }) {
  const paths = {
    food: <><path d="M7 3v18M4 3v5a3 3 0 0 0 6 0V3" /><path d="M17 21V3c-2.5 1.5-4 4.5-4 9h4" /></>,
    liquor: <><path d="M14 3h3v4l2 3v11h-7V10l2-3z" /><path d="M12 14h7M4 12h5l-.6 9H4.6z" /></>,
    hubbly: <><path d="M8 21h8M10 21c-4-2-3-7 0-8V9h4v4c3 1 4 6 0 8M8 9h8M10 5h4l-1 4h-2z" /><path d="M14 13c6-2 6 6 6 6" /></>,
    spaza: <><path d="M3 10h18l-2 10H5z" /><path d="M8 10l3-6M16 10l-3-6M9 14v2M12 14v2M15 14v2" /></>,
    chicks: <><path d="M4 9c1 2 2 3 4 3 1-1 3-2 4-2 0-4 2-6 4-6 1.5 0 2.5 1 2.5 2.5l2 1-2 1c0 7-3 10-7 10s-8-3-7.5-9.5z" /><path d="M10 19v3M14 19v3" /></>,
    parcel: <><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z" /><path d="M4 7.5l8 4.5 8-4.5M12 12v9M8 5.2l8 4.6" /></>,
  };

  return <svg className="cm-service-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {paths[serviceId]}
  </svg>;
}

function ProductCard({ product, vendor }: { product: Product; vendor: Vendor }) {
  const cart = useCart();
  const stockCount = product.track_stock
    ? product.nearby_stock_count ?? product.stock_count
    : null;
  return     <button type="button" className="cm-dish-card" onClick={() => cart.openOptions(product.id)} disabled={!vendor.is_open || !product.is_available}>
    <div className="cm-dish-image">
      {product.image
        ? <Image src={product.image} alt="" fill sizes="(max-width: 639px) 42vw, (max-width: 1023px) 25vw, 220px" unoptimized />
        : <CategoryIcon name={vendor.category?.name} className="h-10 w-10" />}
      {product.promotionLabel && <PromotionTag label={product.promotionLabel} />}
      {!vendor.is_open && <span className="cm-dish-closed-overlay">{vendor.is_checked_in ? "Shop closed" : "Not checked in"}</span>}
    </div>
    <strong>{product.name}</strong>
    <span className="cm-dish-meta"><b>{zar(product.price_cents)}</b> · {vendor.business_name}</span>
    <span className="cm-dish-location">{!product.is_available ? "Currently unavailable" : vendor.public_area_label ?? "Lebowakgomo"}</span>
    {stockCount !== null && <StockCount count={stockCount} nearby={product.nearby_stock_count !== null} />}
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

    const position = () => {
      const railRect = rail.getBoundingClientRect();
      const firstRect = slots[0].getBoundingClientRect();
      const railCenter = railRect.left + rail.clientWidth / 2;
      const firstCenter = firstRect.left + firstRect.width / 2;
      return (railCenter - firstCenter) / firstRect.width;
    };
    const leftFor = (index: number) => {
      const railRect = rail.getBoundingClientRect();
      const slotRect = slots[index].getBoundingClientRect();
      return rail.scrollLeft + slotRect.left - railRect.left - (rail.clientWidth - slotRect.width) / 2;
    };
    const goTo = (index: number, smooth = true) => {
      rail.scrollTo({ left: leftFor(index), behavior: smooth && !reducedMotion ? "smooth" : "auto" });
    };
    const paint = () => {
      const width = slots[0]?.getBoundingClientRect().width;
      if (!width) return;
      const activePosition = position();
      slots.forEach((slot, index) => {
        const offset = index - activePosition;
        const focus = Math.max(0, 1 - Math.abs(offset));
        const card = slot.firstElementChild as HTMLElement | null;
        card?.style.setProperty("--focus", focus.toFixed(3));
        card?.style.setProperty("--side", Math.max(-1, Math.min(1, offset)).toFixed(3));
        slot.style.zIndex = String(Math.round(focus * 10));
      });
      const next = Math.max(0, Math.min(slots.length - 1, Math.round(activePosition)));
      activeIndexRef.current = next;
      setActiveIndex(next);
    };
    const recentre = () => {
      if (draggingRef.current) return;
      if (!slots[0]?.offsetWidth) return;
      const current = Math.max(0, Math.min(slots.length - 1, Math.round(position())));
      const home = midpoint + (current % items.length);
      if (home !== current) {
        goTo(home, false);
        paint();
      }
    };
    const queueRecentre = () => {
      window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(recentre, 260);
    };
    const supportsScrollEnd = "onscrollend" in rail;
    const onScrollEnd = () => {
      window.clearTimeout(settleTimer);
      recentre();
    };
    const onScroll = () => {
      if (!frame) {
        frame = window.requestAnimationFrame(() => {
          frame = 0;
          paint();
        });
      }
      if (!supportsScrollEnd) queueRecentre();
    };
    const onPointerUp = () => {
      draggingRef.current = false;
      if (!supportsScrollEnd) queueRecentre();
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
    if (supportsScrollEnd) rail.addEventListener("scrollend", onScrollEnd);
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
      if (supportsScrollEnd) rail.removeEventListener("scrollend", onScrollEnd);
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
                {unavailable && <span className="cm-market-popular-unavailable">{vendor.is_open ? "Currently unavailable" : vendor.is_checked_in ? "Shop closed" : "Not checked in"}</span>}
              </button>
            </div>
            <button type="button" className="cm-market-popular-info" onClick={() => openProduct(index, product.id)} disabled={unavailable} tabIndex={index === activeIndex ? 0 : -1}>
              <strong>{product.name}</strong>
              <span>{product.description || vendor.business_name}</span>
              {product.track_stock && <StockCount
                count={product.nearby_stock_count ?? product.stock_count ?? 0}
                nearby={product.nearby_stock_count !== null}
              />}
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
  return <article className="cm-vendor-card cm-vendor-card--featured">
    <Link href={`/v/${vendor.slug}`} aria-label={`Open ${vendor.business_name}`}>
      <div className="cm-vendor-photo cm-featured-cover">
        {vendor.cover ? <Image src={vendor.cover} alt="" fill sizes="(max-width: 639px) 300px, 320px" unoptimized /> : <CategoryIcon name={vendor.category?.name} className="h-14 w-14" />}
        {vendor.promotionLabel && <PromotionTag label={vendor.promotionLabel} />}
        <span className="cm-featured-scrim" aria-hidden="true" />
        {!vendor.is_open && <span className="cm-featured-status"><i className="is-closed" />{vendor.is_checked_in ? "Closed" : "Not checked in"}</span>}
        <span className="cm-featured-identity">
          {vendor.logo
            ? <Image src={vendor.logo} alt="" width={40} height={40} unoptimized className="cm-featured-logo" />
            : <span className="cm-featured-logo cm-featured-initials">{initials}</span>}
          <div className="cm-featured-title">
            <h3>{vendor.business_name}</h3>
            <p>{vendor.category?.name ?? "Local favourite"} · {vendor.public_area_label ?? "Lebowakgomo"} · {zar(vendor.minimum_order_cents)} min.</p>
          </div>
        </span>
      </div>
      {vendor.products.length > 0 && <div className={`cm-featured-items ${vendor.products.length > 3 ? "has-second-row" : ""}`}>
        {vendor.products.slice(0, 6).map((product) => <span key={product.id} className="cm-featured-item">
          <span className="cm-featured-item-image">
            {product.image
              ? <Image src={product.image} alt="" fill sizes="92px" unoptimized />
              : <CategoryIcon name={vendor.category?.name} className="h-8 w-8" />}
          </span>
          <b>{product.name}</b>
          <strong>{zar(product.price_cents)}</strong>
          {product.track_stock && <StockCount
            count={product.nearby_stock_count ?? product.stock_count ?? 0}
            nearby={product.nearby_stock_count !== null}
          />}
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
        <h2>Shop</h2>
        <div className="cm-search-category-list" aria-label="Shop food categories">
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
                {product.track_stock && <StockCount
                  count={product.nearby_stock_count ?? product.stock_count ?? 0}
                  nearby={product.nearby_stock_count !== null}
                />}
              </span>
              <span className="cm-search-product-price">{zar(product.price_cents)}</span>
            </Link>
          ))}
        </div> : <div className="cm-search-empty"><CategoryIcon name="All" className="h-7 w-7" /><p>{query ? "No matching menu items. Try another search or category." : "No completed menu sales to rank yet."}</p></div>}
      </section>
    </div>
  </section>;
}

const normalizeText = (value: string | null | undefined) =>
  (value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const productInStock = (product: Product) =>
  !product.track_stock || (product.stock_count ?? 0) > 0 || (product.nearby_stock_count ?? 0) > 0;

const SPIRITS_WORDS = /\b(spirits?|vodka|whisk(?:e)?y|gin|rum|brandy|tequila|liqueurs?|cognac)\b/;

// Does this product belong to the clicked department/sub-category chip (e.g. Liquor → Beer)?
function productMatchesDepartment(product: Product, department: { id: string; name: string }) {
  if (product.catalogue_category_id === department.id || product.catalogue_department_id === department.id) return true;
  const name = normalizeText(department.name);
  if (!name) return false;
  const text = ` ${normalizeText(`${product.name} ${product.menu_category ?? ""} ${product.catalogue_category_name ?? ""}`)} `;
  if (normalizeText(product.catalogue_category_name) === name
    || normalizeText(product.catalogue_department_name) === name
    || normalizeText(product.menu_category) === name) return true;
  if (/liquor|alcohol/.test(name)) {
    return /liquor|alcohol/.test(normalizeText(product.catalogue_department_name))
      || isAlcoholicProduct(product.menu_category, product.name);
  }
  if (/\bbeers?\b/.test(name)) return /\b(beers?|lagers?|ales?|stouts?|pilsners?)\b/.test(text);
  if (/cider|cooler/.test(name)) return /\b(ciders?|coolers?)\b/.test(text);
  if (/\bwines?\b|champagne|bubbly/.test(name)) {
    return /\b(wines?|champagne|bubbly|merlot|cabernet|sauvignon|chardonnay|pinotage|shiraz)\b/.test(text);
  }
  if (SPIRITS_WORDS.test(name)) return SPIRITS_WORDS.test(text);
  return text.includes(` ${name} `);
}

// Does this product match the top-level service/category (no department chip selected)?
function productMatchesBrowseLabels(product: Product, labels: string[], wantsLiquor: boolean) {
  const catalogueDepartment = normalizeText(product.catalogue_department_name);
  const catalogueCategory = normalizeText(product.catalogue_category_name);
  const menuCategory = normalizeText(product.menu_category);
  if (wantsLiquor && (
    /liquor|alcohol/.test(catalogueDepartment)
    || /liquor|alcohol/.test(catalogueCategory)
    || isAlcoholicProduct(product.menu_category, product.name)
  )) return true;
  return labels.some((label) => {
    const normalizedLabel = normalizeText(label);
    return normalizedLabel !== ""
      && (catalogueDepartment.includes(normalizedLabel)
        || catalogueCategory.includes(normalizedLabel)
        || menuCategory === normalizedLabel
        || (menuCategory !== "" && ` ${menuCategory} `.includes(` ${normalizedLabel} `)));
  });
}

export function MarketHome({
  browseMode = false,
  catalogueMode = false,
  initialCategory,
  initialService,
}: {
  browseMode?: boolean;
  catalogueMode?: boolean;
  initialCategory?: string;
  initialService?: string;
} = {}) {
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
  const [shopListCount, setShopListCount] = useState<number | null>(null);
  const [shopListSummaryError, setShopListSummaryError] = useState("");
  const [activeBrowseCategory, setActiveBrowseCategory] = useState(initialCategory);
  const [activeBrowseService, setActiveBrowseService] = useState(initialService);
  const [activeBrowseDepartment, setActiveBrowseDepartment] = useState<{ id: string; slug: string; name: string; parent_id: string | null } | null>(null);
  const [catalogueCategory, setCatalogueCategory] = useState("All items");
  const [catalogueSearchQuery, setCatalogueSearchQuery] = useState("");
  const [moreOpen, setMoreOpen] = useState(false);
  const [headerScrolled, setHeaderScrolled] = useState(false);
  const [homeStickyVisible, setHomeStickyVisible] = useState(false);
  const serviceTilesRef = useRef<HTMLElement | null>(null);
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
    toggleCategory(name);
    const results = document.getElementById("market-results");
    if (results) window.scrollTo({
      top: results.getBoundingClientRect().top + window.scrollY - 120,
      behavior: "smooth",
    });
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
    window.addEventListener("freshmade:open-search", openSearch);
    return () => window.removeEventListener("freshmade:open-search", openSearch);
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
    const updateHeaderState = () => {
      setHeaderScrolled(window.scrollY > 10);
      const serviceTiles = serviceTilesRef.current;
      const headerBottom = window.scrollY > 10
        ? 0
        : document.querySelector(".cm-topbar")?.getBoundingClientRect().bottom ?? 60;
      setHomeStickyVisible(Boolean(serviceTiles && serviceTiles.getBoundingClientRect().bottom <= headerBottom + 4));
    };
    window.addEventListener("scroll", updateHeaderState, { passive: true });
    window.addEventListener("resize", updateHeaderState);
    updateHeaderState();
    return () => {
      window.removeEventListener("scroll", updateHeaderState);
      window.removeEventListener("resize", updateHeaderState);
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
        const result = await cachedFetch(`/api/market${params}`, undefined, MARKET_CACHE_POLICY);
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

  useEffect(() => {
    if (!browseMode) return;
    let active = true;
    const loadShopListCount = async () => {
      try {
        await ensureCustomerSession();
        const response = await fetch("/api/shop-lists/summary", { cache: "no-store" });
        const result = await response.json() as { activeCount?: number; error?: string };
        if (!response.ok) throw new Error(result.error ?? "Could not load your active Shop Lists.");
        if (active) {
          setShopListCount(result.activeCount ?? 0);
          setShopListSummaryError("");
        }
      } catch (reason) {
        if (active) setShopListSummaryError(reason instanceof Error ? reason.message : "Could not load your active Shop Lists.");
      }
    };
    void loadShopListCount();
    return () => { active = false; };
  }, [browseMode]);

  useEffect(() => {
    setActiveBrowseCategory(initialCategory);
    setActiveBrowseService(initialService);
    setActiveBrowseDepartment(null);
  }, [initialCategory, initialService]);

  useEffect(() => {
    if (!browseMode) return;
    const syncFromHistory = () => {
      const params = new URLSearchParams(window.location.search);
      setActiveBrowseCategory(params.get("category") ?? undefined);
      setActiveBrowseService(params.get("service") ?? undefined);
      const departmentSlug = params.get("department");
      if (departmentSlug) {
        const departments = categories.find((category) => category.slug === params.get("category"))?.departments ?? [];
        const department = departments.find((item) => item.slug === departmentSlug)
          ?? departments.flatMap((item) => item.subcategories ?? [])
            .flatMap((item) => [item, ...(item.subcategories ?? [])])
            .find((item) => item.slug === departmentSlug);
        setActiveBrowseDepartment(department ?? null);
      } else {
        setActiveBrowseDepartment(null);
      }
    };
    window.addEventListener("popstate", syncFromHistory);
    return () => window.removeEventListener("popstate", syncFromHistory);
  }, [browseMode, categories]);

  const browseService = browseMode
    ? marketplaceServiceById(activeBrowseService) ?? marketplaceServiceForCategory(activeBrowseCategory)
    : undefined;
  const isBrowseScoped = Boolean(activeBrowseCategory || browseService);
  const browseCategoryIds = useMemo(() => {
    if (!browseMode || (!activeBrowseCategory && !browseService)) return null;
    return marketplaceCategoryIdsForSelection(activeBrowseCategory, categories, browseService?.id);
  }, [browseMode, browseService, categories, activeBrowseCategory]);
  const browseCategory = categories.find((category) => category.slug === activeBrowseCategory)
    ?? categories.find((category) => category.slug === browseService?.categorySlug);
  const browseCategoryLabels = useMemo(() => [
    browseCategory?.name,
    browseService && activeBrowseCategory === browseService.categorySlug ? browseService.label : activeBrowseCategory,
    !activeBrowseCategory ? browseService?.label : undefined,
  ].filter((label): label is string => Boolean(label)), [browseCategory?.name, browseService, activeBrowseCategory]);
  const browseTitle = browseCategory?.name
    ?? browseService?.label
    ?? "Shop";
  const browseServiceCategorySlugs = new Set<string>(browseService?.categorySlugs ?? []);
  const browseCategoryOptions = browseService
    ? ((browseCategory?.departments ?? []).length > 0
      ? []
      : categories.filter((category) => browseServiceCategorySlugs.has(category.slug)))
    : browseMode ? categories : [];
  const masterDepartments = browseCategory?.departments ?? [];
  const browseDepartmentOptions = masterDepartments
    .filter((department, index, departments) =>
      departments.findIndex((item) => item.id === department.id) === index);
  const selectedMasterDepartment = activeBrowseDepartment
    ? browseDepartmentOptions.find((department) =>
      department.id === activeBrowseDepartment.id
      || department.id === activeBrowseDepartment.parent_id)
    : undefined;
  const browseSubcategoryOptions = selectedMasterDepartment?.subcategories ?? [];
  const activeCategoryOption = browseSubcategoryOptions.find((option) => option.id === activeBrowseDepartment?.id
    || option.id === activeBrowseDepartment?.parent_id
    || option.slug === activeBrowseDepartment?.slug);
  const browseSpiritOptions = activeCategoryOption?.subcategories ?? [];
  const matchesSelectedCategories = useCallback((vendor: Vendor) => selectedCategories.length === 0 || selectedCategories.some((name) => {
    const selectedCategory = categories.find((item) => item.name === name);
    return vendorMatchesMarketplaceCategory(vendor, [name], selectedCategory?.categoryIds ?? []);
  }), [categories, selectedCategories]);

  const vendorHomeService = useCallback((vendor: Vendor) => {
    const assignedText = normalizeText([
      vendor.category?.name,
      ...vendor.categories.map((category) => category.name),
    ].filter(Boolean).join(" "));
    if (/garden|fresh produce|nursery/.test(assignedText)) return "gardens";
    const assignedIds = new Set([
      vendor.category?.id,
      ...vendor.categories.map((category) => category.id),
    ].filter((id): id is string => Boolean(id)));
    for (const service of MARKETPLACE_SERVICES) {
      if (service.id === "parcel") continue;
      const serviceIds = new Set(marketplaceServiceCategoryIds(service, categories));
      if ([...assignedIds].some((id) => serviceIds.has(id))) return service.id;
      if (vendor.category?.parent_id && serviceIds.has(vendor.category.parent_id)) return service.id;
    }
    if (/liquor|alcohol|beer|wine|spirits/.test(assignedText)) return "liquor";
    if (/hubbly|shisha|hookah/.test(assignedText)) return "hubbly";
    if (/live chicken|livestock|poultry/.test(assignedText)) return "chicks";
    if (/grocer|spaza|pantry/.test(assignedText)) return "spaza";
    return "food";
  }, [categories]);

  const productService = useCallback((product: Product, vendor: Vendor) => {
    const catalogueDepartment = normalizeText(product.catalogue_department_name);
    const catalogueCategory = normalizeText(product.catalogue_category_name);
    const text = normalizeText(`${product.name} ${product.menu_category}`);
    if (/liquor|alcohol|beer|cider|wine|spirits/.test(`${catalogueDepartment} ${catalogueCategory}`)
      || isAlcoholicProduct(product.menu_category, product.name)) return "liquor";
    if (/hubbly|shisha|hookah/.test(`${catalogueDepartment} ${catalogueCategory} ${text}`)) return "hubbly";
    if (/fresh produce|garden|plant|nursery/.test(`${catalogueDepartment} ${catalogueCategory}`)) return "gardens";
    return vendorHomeService(vendor);
  }, [vendorHomeService]);

  const scopeMatchingVendors = useCallback((requireStock: boolean) => {
    if (!browseMode) {
      return vendors.flatMap((vendor) => {
        const products = vendor.products.filter((product) => {
          if (requireStock && !productInStock(product)) return false;
          const service = productService(product, vendor);
          return service === "food" || service === "gardens";
        });
        return products.length ? [{ ...vendor, products }] : [];
      });
    }
    if (!isBrowseScoped) return vendors;
    if (!browseService) return vendors;
    const isSubCategory = Boolean(activeBrowseCategory && activeBrowseCategory !== browseService.categorySlug);
    const scopeCategoryIds = new Set(browseCategoryIds ?? []);
    return vendors.flatMap((vendor) => {
      const assignedToCategory = Boolean(vendor.category && scopeCategoryIds.has(vendor.category.id))
        || vendor.categories.some((category) => scopeCategoryIds.has(category.id))
        || Boolean(vendor.category?.parent_id && scopeCategoryIds.has(vendor.category.parent_id));
      const products = vendor.products.filter((product) => {
        if (requireStock && !productInStock(product)) return false;
        if (productService(product, vendor) !== browseService.id) return false;
        if (isSubCategory && !assignedToCategory
          && !productMatchesMarketplaceCategory(product, browseCategoryLabels)
          && !productMatchesBrowseLabels(product, browseCategoryLabels, browseService.id === "liquor")) return false;
        if (activeBrowseDepartment && !productMatchesDepartment(product, activeBrowseDepartment)) return false;
        return true;
      });
      return products.length ? [{ ...vendor, products }] : [];
    });
  }, [activeBrowseCategory, activeBrowseDepartment, browseCategoryIds, browseCategoryLabels, browseMode, browseService, isBrowseScoped, productService, vendors]);

  const scopedVendorsIgnoringStock = useMemo(() => scopeMatchingVendors(false), [scopeMatchingVendors]);
  const scopedVendors = useMemo(() => scopeMatchingVendors(true), [scopeMatchingVendors]);

  const visible = useMemo(() => scopedVendors.filter((vendor) => {
    const matchesCategory = matchesSelectedCategories(vendor);
    const matchesOffer = filter === "all" || Boolean(vendor.promotionLabel);
    const text = `${vendor.business_name} ${vendor.description ?? ""} ${vendor.products.map((item) => `${item.name} ${item.description ?? ""}`).join(" ")} ${vendor.category?.name ?? ""} ${vendor.promotionLabel ?? ""}`.toLowerCase();
    return matchesCategory && matchesOffer && text.includes(query.trim().toLowerCase());
  }), [filter, matchesSelectedCategories, query, scopedVendors]);
  const browseScopeHasMatchingItems = browseMode && isBrowseScoped && scopedVendorsIgnoringStock.length > 0;
  const browseScopeHasStock = browseMode && isBrowseScoped && scopedVendors.length > 0;

  const searchCategories = browseMode ? browseCategoryOptions : categories;
  const searchItems = useMemo(() => scopedVendors.flatMap((vendor) => vendor.products.map((product) => ({ product, vendor })))
    .filter(({ product, vendor }) => {
      const searchText = `${product.name} ${product.description ?? ""} ${vendor.business_name} ${vendor.description ?? ""} ${vendor.category?.name ?? ""}`.toLowerCase();
      return matchesSelectedCategories(vendor)
        && (query.trim() !== "" || !popularItemsAvailable || product.order_count > 0)
        && searchText.includes(query.trim().toLowerCase());
    })
    .sort((a, b) => (b.product.order_count ?? 0) - (a.product.order_count ?? 0) || a.product.name.localeCompare(b.product.name))
    .slice(0, 40), [matchesSelectedCategories, popularItemsAvailable, query, scopedVendors]);
  const dishes = useMemo(() => visible.flatMap((vendor) => vendor.products.slice(0, 3).map((product) => ({ product, vendor })))
    .filter(({ product, vendor }) => browseMode || productService(product, vendor) === "food"), [browseMode, productService, visible]);
  const categoryMatches = useCallback((vendor: Vendor, names: string[]) => {
    const categoryIds = categories.filter((category) => names.includes(category.name)).flatMap((category) => category.categoryIds ?? []);
    return vendorMatchesMarketplaceCategory(vendor, names, categoryIds);
  }, [categories]);
  const categoryProducts = useCallback((names: string[], limit: number) => visible.flatMap((vendor) => {
    return vendor.products
      .filter((product) => productMatchesMarketplaceCategory(product, names))
      .map((product) => ({ product, vendor }));
  }).sort((a, b) => b.product.order_count - a.product.order_count).slice(0, limit), [visible]);
  const popularItems = useMemo(() => visible.flatMap((vendor) => vendor.products.map((product) => ({ product, vendor })))
    .filter(({ product, vendor }) => browseMode || productService(product, vendor) === "food")
    .sort((a, b) => b.product.order_count - a.product.order_count || a.product.name.localeCompare(b.product.name))
    .slice(0, 10), [browseMode, productService, visible]);
  const featuredStores = useMemo(() => visible
    .slice()
    .sort((a, b) => Number(b.is_open) - Number(a.is_open)
      || Number(Boolean(b.promotionLabel)) - Number(Boolean(a.promotionLabel))
      || b.products.reduce((sum, product) => sum + product.order_count, 0) - a.products.reduce((sum, product) => sum + product.order_count, 0))
    .slice(0, 7), [visible]);
  const kotaItems = useMemo(() => visible.flatMap((vendor) => {
    if (!categoryMatches(vendor, ["Kotas"])) return [];
    const product = vendor.products
      .filter((item) => productMatchesMarketplaceCategory(item, ["Kotas"]))
      .sort((a, b) => b.order_count - a.order_count)[0];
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
  const serviceSections = useMemo(() => MARKETPLACE_SERVICES
    .filter((service) => service.id !== "parcel"
      && (browseMode ? (!browseService || service.id === browseService.id) : service.id === "food"))
    .map((service) => {
      const categoryIds = marketplaceServiceCategoryIds(service, categories);
      const serviceCategorySlugs = new Set<string>(service.categorySlugs);
      const categoryLabels = [
        service.label,
        ...categories.filter((category) => serviceCategorySlugs.has(category.slug)).map((category) => category.name),
      ];
      const sectionVendors = visible.filter((vendor) =>
        vendorMatchesMarketplaceCategory(vendor, categoryLabels, categoryIds));
      const items = sectionVendors.flatMap((vendor) => {
        const matchingProducts = vendor.products.filter((product) =>
          productMatchesMarketplaceCategory(product, categoryLabels));
        const assignedToService = vendorMatchesMarketplaceCategory(vendor, [], categoryIds);
        const products = matchingProducts.length > 0
          ? matchingProducts
          : assignedToService ? vendor.products : [];
        return products.map((product) => ({ product, vendor }));
      })
        .sort((a, b) => b.product.order_count - a.product.order_count || a.product.name.localeCompare(b.product.name))
        .slice(0, 10);
      return { service, vendors: sectionVendors, items };
    })
    .filter((section) => section.items.length > 0), [browseMode, browseService, categories, visible]);
  const quickPickCategories = ["kotas", "wings", "alcohol", "desserts", "drinks", "frozen-treats", "chips", "livestock"]
    .map((slug) => categories.find((category) => category.slug === slug))
    .filter((category): category is Category => Boolean(category));
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  const selectBrowseCategory = (category: Category) => {
    const service = browseService ?? marketplaceServiceForCategory(category.slug);
    if (catalogueMode) {
      setCatalogueCategory(category.name);
      setActiveBrowseDepartment(null);
      setActiveBrowseCategory(category.slug);
      if (service) setActiveBrowseService(service.id);
      return;
    }
    const params = new URLSearchParams({ category: category.slug });
    if (service) params.set("service", service.id);
    setActiveBrowseDepartment(null);
    setActiveBrowseCategory(category.slug);
    if (service) setActiveBrowseService(service.id);
    window.history.pushState({}, "", `/browse?${params.toString()}`);
  };

  return <div className={`customer-app cm-home${browseMode ? " cm-browse-page" : ""}${catalogueMode ? " cm-shop-catalogue" : ""}${headerScrolled ? " is-header-hidden" : ""}`}>
    <CustomerHeader locationLabel={area} onOpenSearch={openSearch} scrolled={headerScrolled} />
    <main className={`cm-page ${browseMode ? "cm-browse-content" : "cm-home-page"}${catalogueMode ? " cm-shop-catalogue-page" : ""}`}>
      {browseMode ? <>
        <div className="cm-browse-heading">
          <h1>{catalogueMode ? "Shop local stores" : isBrowseScoped ? browseTitle : "Shop local stores"}</h1>
          <p>{catalogueMode ? "Explore shops and menus from every local group." : isBrowseScoped ? `${browseTitle} shops and menus near ${area}` : "Explore shops and menus from every local group."}</p>
          <div className="cm-shoplist-search-row">
            {catalogueMode
              ? <label className="cm-shop-catalogue-search-field">
                <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.5 4.5" /></svg>
                <input value={catalogueSearchQuery} onChange={(event) => setCatalogueSearchQuery(event.target.value)} placeholder="Search everything…" aria-label="Search shop products" />
              </label>
              : <button className="cm-multi-search" type="button" onClick={openSearch}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.5 4.5" /></svg>
                <span>Search {browseService?.label ?? "everything"}…</span>
              </button>}
            <Link className="cm-shoplist-search-button" href="/shop-lists" aria-label={shopListCount && shopListCount > 0 ? `Shop Lists, ${shopListCount} active` : "Shop Lists"}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6h11M9 12h11M9 18h11" /><path d="m3 6 1.5 1.5L7 5M3 12l1.5 1.5L7 11M3 18l1.5 1.5L7 17" /></svg>
              {shopListCount !== null && shopListCount > 0 && <span className="cm-shoplist-badge">{shopListCount > 99 ? "99+" : shopListCount}</span>}
            </Link>
          </div>
          {shopListSummaryError && <p className="cm-shoplist-summary-error" role="status">{shopListSummaryError}</p>}
        </div>
        <nav className="cm-browse-service-nav" aria-label="Shop services">
          {catalogueMode
            ? <button type="button" className={catalogueCategory === "All items" ? "is-active" : ""} onClick={() => {
              setCatalogueCategory("All items");
              setActiveBrowseCategory(undefined);
              setActiveBrowseService(undefined);
              setActiveBrowseDepartment(null);
            }}>
              <MarketCategoryIllustration name="All" /><span>All</span>
            </button>
            : <Link href="/browse" className={!isBrowseScoped ? "is-active" : ""}>
              <MarketCategoryIllustration name="All" /><span>All</span>
            </Link>}
          {MARKETPLACE_SERVICES.map((service) => service.id === "parcel"
            ? <Link key={service.id} href="/parcels" className={browseService?.id === service.id ? "is-active" : ""}>
              <MarketCategoryIllustration name={service.image} /><span>{service.label}</span>
            </Link>
            : catalogueMode
              ? <button
                key={service.id}
                type="button"
                className={browseService?.id === service.id ? "is-active" : ""}
                onClick={() => {
                  const shopCategory: Record<string, string> = {
                    food: "Food",
                    liquor: "Liquor (18+)",
                    hubbly: "Hubbly",
                    spaza: "Groceries",
                    chicks: "Live chickens",
                  };
                  setCatalogueCategory(shopCategory[service.id] ?? "All items");
                  setActiveBrowseCategory(service.categorySlug);
                  setActiveBrowseService(service.id);
                  setActiveBrowseDepartment(null);
                }}
              >
                <MarketCategoryIllustration name={service.image} /><span>{service.label}</span>
              </button>
              : <Link
                key={service.id}
                href={`/browse?category=${service.categorySlug}&service=${service.id}`}
                className={browseService?.id === service.id ? "is-active" : ""}
              >
                <MarketCategoryIllustration name={service.image} /><span>{service.label}</span>
              </Link>)}
        </nav>
        {browseCategoryOptions.length > 0 && browseDepartmentOptions.length === 0 && <section className="cm-quick-picks" aria-label="Shop categories">
          <div className="cm-section-heading"><h2>{browseService ? `${browseService.label} categories` : "Shop by category"}</h2></div>
          <div className="cm-quick-picks-rail">
            {browseCategoryOptions.map((category) => <button
              key={category.slug}
              type="button"
              className={`cm-quick-pick${activeBrowseCategory === category.slug ? " is-selected" : ""}`}
              aria-pressed={activeBrowseCategory === category.slug}
              onClick={() => selectBrowseCategory(category)}
            >
              <i aria-hidden="true"><MarketCategoryIllustration name={category.name} /></i>
              <span>{category.name}</span>
            </button>)}
          </div>
        </section>}
        {browseDepartmentOptions.length > 0 && <section className="cm-browse-hierarchy" aria-label="Shop departments">
          <div className="cm-browse-hierarchy-heading"><h2>{activeBrowseCategory === "alcohol" ? "Liquor departments" : `${browseCategory?.name ?? browseService?.label} departments`}</h2></div>
          <div className="cm-quick-picks-rail">
            {browseDepartmentOptions.map((department) => <button
              key={department.id}
              type="button"
              className={`cm-quick-pick${selectedMasterDepartment?.id === department.id ? " is-selected" : ""}`}
              aria-pressed={selectedMasterDepartment?.id === department.id}
              onClick={() => {
                setActiveBrowseDepartment(selectedMasterDepartment?.id === department.id ? null : department);
                if (catalogueMode) setCatalogueCategory(selectedMasterDepartment?.id === department.id ? "All items" : department.name);
                const params = new URLSearchParams(window.location.search);
                if (selectedMasterDepartment?.id === department.id) params.delete("department");
                else params.set("department", department.slug);
                window.history.replaceState({}, "", `/browse?${params.toString()}`);
                const results = document.getElementById("market-results");
                if (results) window.scrollTo({ top: results.getBoundingClientRect().top + window.scrollY - 120, behavior: "smooth" });
              }}
            >
              <i aria-hidden="true"><CategoryIcon name={department.name} className="h-8 w-8" /></i>
              <span>{department.name}</span>
            </button>)}
          </div>
          {browseSubcategoryOptions.length > 0 && <div className="cm-browse-hierarchy-level">
            <div className="cm-browse-hierarchy-heading cm-browse-subcategories-heading"><h3>{selectedMasterDepartment?.name} categories</h3></div>
            <div className="cm-quick-picks-rail">
              {browseSubcategoryOptions.map((subcategory) => <button
                key={subcategory.id}
                type="button"
                className={`cm-quick-pick${activeBrowseDepartment?.id === subcategory.id ? " is-selected" : ""}`}
                aria-pressed={activeBrowseDepartment?.id === subcategory.id}
                onClick={() => {
                  setActiveBrowseDepartment(activeBrowseDepartment?.id === subcategory.id ? null : subcategory);
                  if (catalogueMode) setCatalogueCategory(activeBrowseDepartment?.id === subcategory.id ? "All items" : subcategory.name);
                  const params = new URLSearchParams(window.location.search);
                  if (activeBrowseDepartment?.id === subcategory.id) params.delete("department");
                  else params.set("department", subcategory.slug);
                  window.history.replaceState({}, "", `/browse?${params.toString()}`);
                }}
              >
                <i aria-hidden="true"><CategoryIcon name={subcategory.name} className="h-8 w-8" /></i>
                <span>{subcategory.name}</span>
              </button>)}
            </div>
          </div>}
          {browseSpiritOptions.length > 0 && <div className="cm-browse-hierarchy-level">
            <div className="cm-browse-hierarchy-heading cm-browse-subcategories-heading"><h3>{activeCategoryOption?.name} types</h3></div>
            <div className="cm-quick-picks-rail">
              {browseSpiritOptions.map((spirit) => <button
                key={spirit.id}
                type="button"
                className={`cm-quick-pick${activeBrowseDepartment?.id === spirit.id ? " is-selected" : ""}`}
                aria-pressed={activeBrowseDepartment?.id === spirit.id}
                onClick={() => {
                  setActiveBrowseDepartment(activeBrowseDepartment?.id === spirit.id ? null : spirit);
                  if (catalogueMode) setCatalogueCategory(activeBrowseDepartment?.id === spirit.id ? "All items" : spirit.name);
                  const params = new URLSearchParams(window.location.search);
                  if (activeBrowseDepartment?.id === spirit.id) params.delete("department");
                  else params.set("department", spirit.slug);
                  window.history.replaceState({}, "", `/browse?${params.toString()}`);
                }}
              >
                <i aria-hidden="true"><CategoryIcon name={spirit.name} className="h-8 w-8" /></i>
                <span>{spirit.name}</span>
              </button>)}
            </div>
          </div>}
        </section>}
        <section className="cm-shoplist-cards" aria-label="Shop Lists">
          <Link href="/shop-lists/new?kind=shopping" className="cm-shoplist-card">
            <span aria-hidden="true">☷</span><strong>Shopping list</strong><small>Build a list and shop it</small>
          </Link>
          <Link href="/shop-lists/new?kind=stokvel" className="cm-shoplist-card">
            <span aria-hidden="true">◉</span><strong>Stokvel</strong><small>One organiser shops the list</small>
          </Link>
          <Link href="/shop-lists/new?kind=errands" className="cm-shoplist-card">
            <span aria-hidden="true">↗</span><strong>Errands</strong><small>Items outside the catalogue</small>
          </Link>
        </section>
      </> : <>
        <button className="cm-multi-search" type="button" onClick={openSearch}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.5 4.5" /></svg>
          <span>Search food, drinks, groceries…</span>
        </button>
        <h1 className="cm-greeting">{greeting}</h1>
        <section ref={serviceTilesRef} className="cm-service-tiles" aria-label="Explore marketplace services">
          {MARKETPLACE_SERVICES.map((service) => <Link
            href={service.id === "parcel" ? "/parcels" : `/browse?category=${service.categorySlug}&service=${service.id}`}
            key={service.id}
            className={`cm-service-tile cm-service-tile--${service.id}`}
          >
            <MarketplaceServiceIcon serviceId={service.id} />
            <span className="cm-service-copy"><strong>{service.label}</strong><small>{service.detail}</small></span>
            <MarketCategoryIllustration name={service.image} className={`cm-service-art cm-service-art--${service.id}`} />
          </Link>)}
        </section>
        <div className={`cm-home-category-sticky${homeStickyVisible ? " is-visible" : ""}`}>
          <div className="cm-home-category-sticky-inner">
            <nav className="cm-home-category-sticky-rail" aria-label="Marketplace categories">
              <button className="cm-home-category-search" type="button" aria-label="Search" onClick={openSearch}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.5 4.5" /></svg>
              </button>
              {MARKETPLACE_SERVICES.map((service) => <Link
                href={service.id === "parcel" ? "/parcels" : `/browse?category=${service.categorySlug}&service=${service.id}`}
                key={service.id}
                className={`cm-home-category-pill cm-home-category-pill--${service.id}`}
              >
                <MarketCategoryIllustration name={service.image} className={`cm-home-category-pill-image cm-home-category-pill-image--${service.id}${service.id === "food" ? " is-round" : ""}`} />
                <span>{service.label}</span>
              </Link>)}
              <button className="cm-home-more-button" type="button" aria-label="More customer services" aria-expanded={moreOpen} onClick={() => setMoreOpen((open) => !open)}>+</button>
            </nav>
            {moreOpen && <div className="cm-home-more-sheet" role="menu" aria-label="More customer services">
              <Link href="/shop-lists" role="menuitem" onClick={() => setMoreOpen(false)}>Shop Lists</Link>
              <Link href="/shop-lists/new?kind=stokvel" role="menuitem" onClick={() => setMoreOpen(false)}>Stokvel list</Link>
              <Link href="/shop-lists/new?kind=errands" role="menuitem" onClick={() => setMoreOpen(false)}>Errands</Link>
            </div>}
          </div>
        </div>
        <section className="cm-quick-picks" aria-label="Quick picks">
          <div className="cm-section-heading"><h2>Quick picks</h2></div>
          <div className="cm-quick-picks-rail">
            {quickPickCategories.map((category) => <button key={category.slug} type="button" className={`cm-quick-pick${selectedCategories.includes(category.name) ? " is-selected" : ""}`} aria-pressed={selectedCategories.includes(category.name)} onClick={() => toggleMenuCategory(category.name)}>
              <i aria-hidden="true"><MarketCategoryIllustration name={category.name} /></i>
              <span>{category.name}</span>
            </button>)}
          </div>
        </section>
        <AdCampaignSlots placement="thin_strip" />
        <PromotionBanners />
      </>}

      <div className="cm-filter-rail" role="group" aria-label={catalogueMode ? "Shop products" : "Filter shops"}>
        {catalogueMode
          ? <button type="button" className="is-active" aria-pressed="true" onClick={() => {
            setCatalogueCategory("All items");
            setActiveBrowseCategory(undefined);
            setActiveBrowseService(undefined);
            setActiveBrowseDepartment(null);
          }}>All items</button>
          : <>
            <button type="button" className={filter === "all" ? "is-active" : ""} aria-pressed={filter === "all"} onClick={() => { setFilter("all"); setSelectedCategories([]); }}>All local shops</button>
            <button type="button" className={filter === "offers" ? "is-active" : ""} aria-pressed={filter === "offers"} onClick={() => setFilter("offers")}>Current offers</button>
          </>}
      </div>
      {!browseMode && <>
        <AdCampaignSlots placement="mid_banner" />
        <AdCampaignSlots placement="sponsored_listing" />
      </>}

      {catalogueMode
        ? <ShopCataloguePage selectedCategory={catalogueCategory} searchQuery={catalogueSearchQuery} />
        : <div id="market-results">
        {loading ? <Loader size={88} label="Loading local shops…" className="fm-loader--block" /> : loadError ? <section className="cm-empty-state" role="alert">
          <h2>Shops couldn’t load</h2><p>{loadError}</p><button type="button" className="cm-button cm-button--small" onClick={() => { setLoading(true); setReloadCount((count) => count + 1); }}>Try again</button>
        </section> : visible.length ? <>
          {popularItems.length > 0 && <PopularNearCarousel items={popularItems} onSeeAll={openSearch} />}
          {featuredStores.length > 0 && <section className="cm-section">
            <div className="cm-section-heading"><h2>Featured stores</h2><span>Near you</span></div>
            <div className="cm-vendor-rail">{featuredStores.map((vendor) => <VendorCard key={vendor.id} vendor={vendor} />)}</div>
          </section>}
          {serviceSections.map(({ service, vendors: sectionVendors, items }) => <section key={service.id} className="cm-section">
            <div className="cm-section-heading">
              <h2>{service.label} near you</h2>
              <span>{sectionVendors.length} {sectionVendors.length === 1 ? "shop" : "shops"}</span>
            </div>
            <div className="cm-dish-rail">{items.map(({ product, vendor }) => <ProductCard key={product.id} product={product} vendor={vendor} />)}</div>
            <div className="cm-vendor-rail">{sectionVendors.map((vendor) => <VendorCard key={vendor.id} vendor={vendor} />)}</div>
          </section>)}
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
          <h2>{query || filter === "offers"
            ? "No matches just yet"
            : browseMode && browseScopeHasMatchingItems && !browseScopeHasStock
              ? "No items in stock"
              : browseMode ? `No ${browseTitle.toLowerCase()} shops yet`
                : "Your local food spots are on their way"}</h2>
          <p>{query || filter === "offers"
            ? "Try another search or shop all local stores."
            : browseMode && browseScopeHasMatchingItems && !browseScopeHasStock
              ? `There are no ${activeBrowseDepartment?.name ?? browseTitle} items in stock right now.`
              : browseMode ? `Approved shops and menus in ${browseTitle} will appear here as local businesses join.`
                : "Approved, open vendors will appear here when they are available in your area."}</p>
          {browseMode
            ? <Link className="cm-button cm-button--small" href="/browse">Shop all groups</Link>
            : (query || filter === "offers") && <button type="button" className="cm-button cm-button--small" onClick={() => { setQuery(""); setFilter("all"); setSelectedCategories([]); }}>Show all shops</button>}
        </section>}
        </div>}
    </main>
    {searchSheet !== "closed" && <SearchSheet
      categories={searchCategories}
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
