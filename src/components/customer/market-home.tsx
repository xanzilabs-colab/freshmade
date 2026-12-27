"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { zar } from "@/lib/money";
import { displayProductName } from "@/lib/product-display";
import { CustomerHeader } from "./customer-header";
import { PromotionBanners } from "./promotion-banners";
import { AdCampaignSlots } from "./ad-campaign-slots";
import { PromotionTag } from "./promotion-tag";
import { adCampaignHref, trackAdCampaignClick } from "@/lib/ad-campaign-destination";
import { CategoryIcon, MarketCategoryIllustration } from "@/components/category-icon";
import { useCart } from "./cart-store";
import { cachedFetch, peekCachedJson, subscribeClientReadCache } from "@/lib/client-read-cache";
import { Loader } from "@/components/ui/loader";
import { HighVolumeNotice } from "./high-volume-notice";
import { StockCount } from "./stock-count";
import { usePolling } from "@/lib/polling/usePolling";
import { ensureCustomerSession } from "@/lib/customer-session";
import { matchesShopCatalogueCategory } from "@/lib/shop-catalogue-category";
import { GROUP_ORDER } from "@/lib/shop/taxonomy";
import type { GroupKey } from "@/lib/shop/types";
import { insertSponsored } from "@/lib/marketplace-sponsored";
import { ShopCataloguePage } from "./shop-catalogue-page";
import { localMarketBundleLabel } from "@/lib/local-markets";
import { formatDistanceMeters } from "@/lib/geo";
import { shopCoverPlaceholder, SHOP_LOGO_PLACEHOLDER } from "@/lib/shop-image-placeholders";
import { ShopFallbackImage } from "./shop-fallback-image";
import { useMarketListingAnalytics } from "@/lib/market-listing-analytics";
import {
  homepageCampaignPlacements,
  missingHomepagePlacementAnchors,
  placementsAtHomepageAnchor,
  resolveHomepageSectionOrder,
  type HomepagePlacementConfig,
  type HomepageSectionConfig,
  type HomepageSectionId,
} from "@/lib/homepage-layout";
import {
  MARKETPLACE_SERVICES,
  marketplaceCategoryIdsForSelection,
  marketplaceServiceById,
  marketplaceServiceCategoryIds,
  marketplaceServiceForCategory,
} from "@/lib/marketplace-services";
import {
  filterMarketplaceProductsByCategories,
  isAlcoholicProduct,
  productMatchesMarketplaceCategory,
  vendorMatchesMarketplaceCategory,
} from "@/lib/marketplace-product-categories";
import { isHubblyBrowseProduct, productMatchesBrowseDepartment } from "@/lib/market-product-taxonomy";

type Product = {
  id: string;
  name: string;
  description: string | null;
  menu_category: string;
  price_cents: number;
  prep_minutes: number | null;
  ready_now: boolean;
  is_available: boolean;
  track_stock: boolean;
  stock_count: number | null;
  nearby_stock_count: number | null;
  catalogue_department_id: string | null;
  catalogue_department_name: string | null;
  catalogue_category_id: string | null;
  catalogue_category_name: string | null;
  catalogue_subcategory_id: string | null;
  catalogue_subcategory_name: string | null;
  image: string | null;
  promotionLabel: string | null;
  order_count: number;
  ranking_score: number | null;
  ranking_rank: number | null;
  local_market_category_id: string | null;
  local_market_category_name: string | null;
  local_market_parent_category_id: string | null;
  local_market_parent_category_name: string | null;
  market_bundle_type: "single" | "weight" | "count" | null;
  market_bundle_value: number | string | null;
  market_bundle_unit: string | null;
  livestock_category_id?: string | null;
  livestock_category_name?: string | null;
  livestock_category_slug?: string | null;
  livestock_color?: "white" | "brown" | null;
};

function compareProductRank(a: Product, b: Product) {
  if (a.ranking_rank !== null && b.ranking_rank !== null) return a.ranking_rank - b.ranking_rank;
  if (a.ranking_rank !== null) return -1;
  if (b.ranking_rank !== null) return 1;
  if (a.ranking_score === null && b.ranking_score === null) {
    return b.order_count - a.order_count || a.name.localeCompare(b.name);
  }
  if (a.ranking_score === null) return 1;
  if (b.ranking_score === null) return -1;
  return b.ranking_score - a.ranking_score || a.name.localeCompare(b.name);
}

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
  within_opening_hours?: boolean;
  next_open_at: string | null;
  high_volume: boolean;
  capacity_reached: boolean;
  accepts_delivery: boolean;
  accepts_collection: boolean;
  minimum_order_cents: number;
  distance_m?: number | null;
  default_prep_minutes?: number | null;
  ranking_score: number | null;
  ranking_rank: number | null;
  popular_shop_score?: number | null;
  popular_shop_rating?: number | null;
  average_rating?: number;
  review_count?: number;
  promotionLabel: string | null;
  category: { id: string; name: string; parent_id: string | null } | null;
  categories: { id: string; name: string; parent_id: string | null }[];
  products: Product[];
};

function compareVendorRank(a: Vendor, b: Vendor) {
  if (a.ranking_rank !== null && b.ranking_rank !== null) return a.ranking_rank - b.ranking_rank;
  if (a.ranking_rank !== null) return -1;
  if (b.ranking_rank !== null) return 1;
  if (a.ranking_score === null && b.ranking_score === null) return 0;
  if (a.ranking_score === null) return 1;
  if (b.ranking_score === null) return -1;
  return b.ranking_score - a.ranking_score;
}

function comparePopularShopRank(a: Vendor, b: Vendor) {
  if (a.popular_shop_score === null || a.popular_shop_score === undefined) {
    return b.popular_shop_score === null || b.popular_shop_score === undefined
      ? compareVendorRank(a, b)
      : 1;
  }
  if (b.popular_shop_score === null || b.popular_shop_score === undefined) return -1;
  return b.popular_shop_score - a.popular_shop_score || compareVendorRank(a, b);
}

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
type CategoryStoreFilter = "offers" | "under30" | "topRated";
type ShopVisibilitySlot = {
  id: string;
  type: string;
  anchor_section_id: string;
  vendor_id: string;
  product_id?: string;
  limit?: number;
};
type SponsoredListingCampaign = {
  id: string;
  merchant_id: string;
  target_type: "store" | "menu_item";
  target_item_id: string | null;
  category_slug: string | null;
};
type SponsoredProductItem = {
  product: Product;
  vendor: Vendor;
  sponsored?: boolean;
  adHref?: string;
  onAdClick?: () => void;
};
type SponsoredVendorItem = {
  vendor: Vendor;
  sponsored?: boolean;
  adHref?: string;
  onAdClick?: () => void;
};
const MARKET_CACHE_POLICY = { maxAgeMs: 60_000, staleWhileRevalidateMs: 7 * 24 * 60 * 60_000, browserCache: true, persist: true, scope: "public" };
const MARKET_CONTENT_CACHE_POLICY = { maxAgeMs: 60_000, staleWhileRevalidateMs: 24 * 60 * 60_000, browserCache: true, persist: true, scope: "public" };
const SPONSORED_LISTING_CACHE_POLICY = { maxAgeMs: 15_000, staleWhileRevalidateMs: 60 * 60_000, browserCache: true, persist: true, scope: "public" };
const MARKET_REQUEST_TIMEOUT_MS = 20_000;
const FOOD_CATEGORY_SLUGS = MARKETPLACE_SERVICES.find((service) => service.id === "food")?.categorySlugs ?? [];
const SHOP_BROWSE_CATEGORIES = new Set(["drinks", "alcohol", "garden", "livestock", "spaza", "hubbly", "local-markets", "butcheries"]);
const SHOP_SERVICE_TABS: { group: GroupKey; label: string; filter: string; image: string; category?: string; href?: string }[] = [
  { group: "all", label: "All", filter: "All items", image: "All" },
  { group: "groceries", label: "Groceries", filter: "Groceries", category: "spaza", image: "Grocery" },
  { group: "butchery", label: "Butchery", filter: "Butchery", category: "butcheries", image: "Meat & Poultry" },
  { group: "drinks", label: "Drinks", filter: "Drinks", category: "drinks", image: "Drinks" },
  { group: "liquor", label: "Liquor (18+)", filter: "Liquor (18+)", category: "alcohol", image: "Alcohol" },
  { group: "hubbly", label: "Hubbly", filter: "Hubbly", category: "hubbly", image: "Hubbly" },
  { group: "livestock", label: "Live Stock", filter: "Live Stock", category: "livestock", image: "Live chickens" },
  { group: "markets", label: "Markets", filter: "Fresh from local markets", category: "garden", image: "Garden" },
  { group: "motor-care", label: "Motor Care", filter: "Motor Care", image: "Motor Care" },
  { group: "electronics", label: "Electronics & Accessories", filter: "Electronics & Accessories", image: "Electronics" },
] as const;

const SHORT_BROWSE_LABELS: Record<string, string> = {
  "gardens and local market": "Markets",
  "garden fresh": "Markets",
  "fresh produce": "Produce",
  "home & garden": "Garden",
  "household & cleaning": "Household",
  "personal care": "Personal",
  "snacks & sweets": "Snacks",
  "coffee, tea & hot drinks": "Hot drinks",
  "beverages, juices & cordials": "Drinks",
  "dairy & eggs": "Dairy",
  "meat & seafood": "Meat",
  "pantry & dry goods": "Pantry",
  "frozen foods": "Frozen",
  "liquor, beer & wine": "Liquor",
  "wine, beer & spirits (18+)": "Liquor",
  "vapes & nicotine (18+)": "Hubbly",
  "drinks & juices": "Drinks",
};

function shortBrowseLabel(name: string) {
  const normalized = name.trim().toLocaleLowerCase();
  if (SHORT_BROWSE_LABELS[normalized]) return SHORT_BROWSE_LABELS[normalized];
  const compact = name.replace(/\band\b|&/gi, " ").replace(/\s+/g, " ").trim();
  return compact.length <= 12 ? compact : `${compact.slice(0, 11).trim()}…`;
}

function browseDepartmentPillStyle(index: number, count: number): CSSProperties & {
  "--cm-service-light": string;
  "--cm-service-mid": string;
  "--cm-service-dark": string;
} {
  const hue = Math.round(index * 360 / Math.max(count, 1));
  return {
    "--cm-service-light": `hsl(${hue} 68% 60%)`,
    "--cm-service-mid": `hsl(${hue} 70% 44%)`,
    "--cm-service-dark": `hsl(${hue} 72% 31%)`,
  };
}

function closedStatusLabel(vendor: Pick<Vendor, "is_checked_in" | "next_open_at">) {
  if (!vendor.is_checked_in) return "Not checked in";
  if (!vendor.next_open_at) return "Closed";
  const time = new Date(vendor.next_open_at).toLocaleTimeString("en-ZA", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Africa/Johannesburg",
  });
  return `Closed · Opens at ${time}`;
}

function ProductCard({
  product,
  vendor,
  sponsored = false,
  adHref,
  onAdClick,
}: {
  product: Product;
  vendor: Vendor;
  sponsored?: boolean;
  adHref?: string;
  onAdClick?: () => void;
}) {
  const cart = useCart();
  const prefetchDetails = () => {
    void cachedFetch(`/api/catalog/products/${product.id}`, {}, {
      maxAgeMs: 30_000,
      staleWhileRevalidateMs: 60_000,
      browserCache: true,
    })
      .catch((error: unknown) => console.error("Could not prefetch menu item details.", error));
  };
  const stockCount = product.track_stock
    ? product.nearby_stock_count ?? product.stock_count
    : null;
  const content = <>
    <div className="cm-dish-image">
      {product.image
        ? <Image src={product.image} alt="" fill sizes="(max-width: 639px) 42vw, (max-width: 1023px) 25vw, 220px" unoptimized />
        : <CategoryIcon name={vendor.category?.name} className="h-10 w-10" />}
      <ShopFallbackImage className="cm-dish-shop-logo" src={vendor.logo} fallbackSrc={SHOP_LOGO_PLACEHOLDER} alt="" width={42} height={42} unoptimized />
      {sponsored ? <PromotionTag label="Sponsored" /> : product.promotionLabel && <PromotionTag label={product.promotionLabel} />}
      {!vendor.is_open && <span className="cm-dish-closed-overlay">{closedStatusLabel(vendor)}</span>}
    </div>
    <strong className="cm-dish-name">{displayProductName(product.name)}</strong>
    <span className="cm-dish-meta"><b>{zar(product.price_cents)}</b> · {vendor.business_name}</span>
    {stockCount !== null && <StockCount count={stockCount} nearby={product.nearby_stock_count !== null} />}
    {vendor.high_volume && <HighVolumeNotice />}
  </>;
  const listingTracking = {
    "data-market-listing-view": "",
    "data-market-listing-type": "product",
    "data-market-listing-id": product.id,
    "data-market-listing-tap": "",
  };
  if (adHref) return <Link {...listingTracking} className="cm-dish-card" href={adHref} onClick={onAdClick}>
    {content}
  </Link>;
  if (!vendor.is_open) return <Link {...listingTracking} className="cm-dish-card" href={`/v/${vendor.slug}`} aria-label={`${displayProductName(product.name)} from closed shop ${vendor.business_name}. Browse shop`}>
    {content}
  </Link>;
  return <button
    {...listingTracking}
    type="button"
    className="cm-dish-card"
    onPointerEnter={prefetchDetails}
    onFocus={prefetchDetails}
    onClick={() => cart.openOptions(product.id)}
    disabled={!product.is_available}
  >
    {content}
  </button>;
};

function TodayDealCard({ product, vendor }: { product: Product; vendor: Vendor }) {
  const cart = useCart();
  const productName = displayProductName(product.name);
  const productHref = `/v/${vendor.slug}/i/${product.id}`;
  const unavailable = !vendor.is_open || !product.is_available;
  return <article
    className="cm-today-deal-card"
    data-market-listing-view=""
    data-market-listing-type="product"
    data-market-listing-id={product.id}
  >
    <div className="cm-today-deal-visual">
      <Link className="cm-today-deal-image" href={productHref} aria-label={`View ${productName}`}>
        {product.image
          ? <Image src={product.image} alt="" fill sizes="64px" unoptimized loading="lazy" decoding="async" />
          : <CategoryIcon name={vendor.category?.name} className="h-8 w-8" />}
      </Link>
      <button
        type="button"
        className="cm-today-deal-add"
        aria-label={`Choose options for ${productName}`}
        disabled={unavailable}
        data-market-listing-tap=""
        data-market-listing-type="product"
        data-market-listing-id={product.id}
        onClick={() => cart.openOptions(product.id)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
      </button>
    </div>
    <div className="cm-today-deal-copy">
      <span className="cm-today-deal-tag">{product.promotionLabel}</span>
      <Link className="cm-today-deal-name" href={productHref} title={productName}>{productName}</Link>
      <div className="cm-today-deal-bottom">
        <strong className="cm-today-deal-price">{zar(product.price_cents)}</strong>
      </div>
    </div>
  </article>;
}

function LocalMarketProductCard({ product, vendor }: { product: Product; vendor: Vendor }) {
  const cart = useCart();
  const bundleLabel = product.market_bundle_type
    ? localMarketBundleLabel({
      market_bundle_type: product.market_bundle_type,
      market_bundle_value: product.market_bundle_value,
      market_bundle_unit: product.market_bundle_unit,
    })
    : "";
  const canOrder = vendor.is_open && product.is_available && productInStock(product);
  const unavailableLabel = !vendor.is_open
    ? vendor.within_opening_hours ? "Not taking orders" : "Seller closed"
    : "Unavailable";
  return <button
    data-market-listing-view=""
    data-market-listing-type="product"
    data-market-listing-id={product.id}
    data-market-listing-tap=""
    type="button"
    className="cm-local-market-card"
    onClick={() => cart.openOptions(product.id)}
    disabled={!canOrder}
    aria-label={`${canOrder ? "Add" : unavailableLabel}: ${product.local_market_category_name ?? "Produce"}, ${bundleLabel}, ${zar(product.price_cents)}`}
  >
    <span className="cm-local-market-photo">
      {product.image
        ? <Image src={product.image} alt="" fill sizes="(max-width: 639px) 42vw, 184px" unoptimized loading="lazy" decoding="async" />
        : <CategoryIcon name="Garden" className="h-10 w-10" />}
      {canOrder
        ? <span className="cm-local-market-add" aria-hidden="true">+</span>
        : <span className="cm-local-market-unavailable">{unavailableLabel}</span>}
    </span>
    <strong>{product.local_market_category_name ?? "Produce"}</strong>
    <span className="cm-local-market-bundle">{bundleLabel}</span>
    <b>{zar(product.price_cents)}</b>
  </button>;
}

function LocalMarketBrowseSection({
  items,
  loading,
  error,
  onRetry,
}: {
  items: SponsoredProductItem[];
  loading: boolean;
  error?: string;
  onRetry?: () => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  useEffect(() => {
    if (!isOpen) return;
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = oldOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isOpen]);

  return <section className="cm-section cm-local-market-section" aria-labelledby="cm-local-market-title">
    <div className="cm-section-heading">
      <h2 id="cm-local-market-title">Fresh from local markets</h2>
      <span>{loading ? "Loading listings…" : error ? "Listings unavailable" : `${items.length} produce listings`}</span>
    </div>
    {items.length > 0
      ? <div className="cm-dish-rail cm-local-market-rail">
        {items.slice(0, 10).map(({ product, vendor }) => <LocalMarketProductCard key={product.id} product={product} vendor={vendor} />)}
        <button type="button" className="cm-local-market-view-all" onClick={() => setIsOpen(true)}>
          <span>View all</span>
          <small>{items.length} listings</small>
          <span aria-hidden="true">→</span>
        </button>
      </div>
      : <div className="cm-local-market-empty">
        <p>{loading ? "Loading local produce listings…" : error ? "Fresh market listings couldn’t load." : "No fresh market listings are available right now."}</p>
        {!loading && <button type="button" onClick={error ? onRetry : () => setIsOpen(true)}>{error ? "Try again" : "View all"}</button>}
      </div>}
    {isOpen && <section className="cm-local-market-overlay" role="dialog" aria-modal="true" aria-label="All fresh market listings">
      <header className="cm-local-market-overlay-header">
        <button type="button" onClick={() => setIsOpen(false)} aria-label="Back to Browse">←</button>
        <div><h2>Fresh from local markets</h2><p>{items.length} produce listings</p></div>
        <button type="button" onClick={() => setIsOpen(false)} aria-label="Close fresh market listings">×</button>
      </header>
      <div className="cm-local-market-all-listings">
        {items.length > 0
          ? items.map(({ product, vendor }) => <LocalMarketProductCard key={product.id} product={product} vendor={vendor} />)
          : <p className="cm-local-market-empty-copy">No fresh market listings are available right now.</p>}
      </div>
    </section>}
  </section>;
}

function LiveStockProductCard({ product, vendor }: { product: Product; vendor: Vendor }) {
  const cart = useCart();
  const bundleLabel = product.market_bundle_type
    ? localMarketBundleLabel({
      market_bundle_type: product.market_bundle_type,
      market_bundle_value: product.market_bundle_value,
      market_bundle_unit: product.market_bundle_unit,
    })
    : "";
  const categoryLabel = product.livestock_category_name
    ? `${product.livestock_category_name}${product.livestock_color ? ` · ${product.livestock_color[0].toLocaleUpperCase()}${product.livestock_color.slice(1)}` : ""}`
    : displayProductName(product.name);
  const canOrder = vendor.is_open && product.is_available && productInStock(product);
  return <button
    data-market-listing-view=""
    data-market-listing-type="product"
    data-market-listing-id={product.id}
    data-market-listing-tap=""
    type="button"
    className="cm-live-stock-card"
    onClick={() => cart.openOptions(product.id)}
    disabled={!canOrder}
    aria-label={`${categoryLabel}, ${bundleLabel || "available"}, ${zar(product.price_cents)}${canOrder ? "" : ", currently unavailable"}`}
  >
    <span className="cm-live-stock-photo">
      {product.image
        ? <Image src={product.image} alt="" fill sizes="(max-width: 639px) 46vw, 220px" unoptimized loading="lazy" decoding="async" />
        : <CategoryIcon name="Live chickens" className="h-10 w-10" />}
      {!canOrder && <span className="cm-local-market-unavailable">{vendor.is_open ? "Unavailable" : "Seller closed"}</span>}
    </span>
    <strong>{categoryLabel}</strong>
    <span className="cm-live-stock-detail">{[bundleLabel, vendor.business_name].filter(Boolean).join(" · ")}</span>
    <b>{zar(product.price_cents)}</b>
  </button>;
}

function FreshPoultrySection({ items }: { items: SponsoredProductItem[] }) {
  if (!items.length) return null;
  return <section className="cm-section cm-live-stock-section" aria-labelledby="cm-live-stock-title">
    <div className="cm-section-heading">
      <h2 id="cm-live-stock-title">Fresh Poultry</h2>
      <span>{items.length} listings</span>
    </div>
    <div className="cm-dish-rail cm-live-stock-rail">
      {items.map(({ product, vendor }) => <LiveStockProductCard key={product.id} product={product} vendor={vendor} />)}
    </div>
  </section>;
}

function formatReviewCount(count: number) {
  if (count < 1000) return String(count);
  return `${(count / 1000).toFixed(count >= 10000 ? 0 : 1).replace(/\.0$/, "")}k`;
}

function PopularNearCarousel({
  items,
  onSeeAll,
}: {
  items: SponsoredProductItem[];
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
      const secondRect = slots[1]?.getBoundingClientRect();
      const railCenter = railRect.left + rail.clientWidth / 2;
      const firstCenter = firstRect.left + firstRect.width / 2;
      const step = secondRect ? secondRect.left - firstRect.left : firstRect.width;
      return (railCenter - firstCenter) / step;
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
  const openProduct = (index: number) => {
    if (index !== activeIndexRef.current) {
      goToRef.current(index);
      return;
    }
    const item = items[index % items.length];
    if (item.adHref) {
      item.onAdClick?.();
      window.location.assign(item.adHref);
    } else if (!item.vendor.is_open) {
      window.location.assign(`/v/${item.vendor.slug}`);
    } else {
      cart.openOptions(item.product.id);
    }
  };

  return <section className="cm-section cm-market-popular" aria-labelledby="cm-market-popular-title">
    <div className="cm-market-popular-heading">
      <h2 id="cm-market-popular-title">Quick picks</h2>
      <button type="button" onClick={onSeeAll}>
        See all
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
      </button>
    </div>
    <div className="cm-market-popular-rail" ref={railRef} aria-label="Popular dishes" aria-roledescription="carousel">
      {Array.from({ length: items.length * 5 }, (_, index) => {
        const { product, vendor, sponsored } = items[index % items.length];
        const displayName = displayProductName(product.name);
        const unavailable = !vendor.is_open || !product.is_available;
        const rating = vendor.average_rating ?? 0;
        const reviews = vendor.review_count ?? 0;
        const prepMinutes = product.prep_minutes ?? vendor.default_prep_minutes ?? null;
        const pill = product.ready_now ? "Ready now" : prepMinutes ? `${prepMinutes} min` : null;
        const focusable = index === activeIndex ? 0 : -1;
        const blocked = vendor.is_open && !product.is_available;
        return <div
          className="cm-market-popular-slot"
          key={`${index}-${product.id}`}
          role="group"
          aria-roledescription="slide"
          aria-label={`${(index % items.length) + 1} of ${items.length}: ${displayName}`}
          aria-hidden={index !== activeIndex}
        >
          <article
            className="cm-market-popular-card"
            data-market-listing-view=""
            data-market-listing-type="product"
            data-market-listing-id={product.id}
          >
            <div className="cm-market-popular-media">
              <button type="button" data-market-listing-tap="" data-market-listing-type="product" data-market-listing-id={product.id} className={`cm-market-popular-photo ${product.image ? "" : "is-empty"}`} onClick={() => openProduct(index)} disabled={blocked} tabIndex={focusable} aria-label={vendor.is_open ? `Choose ${displayName}` : `Browse ${vendor.business_name}`}>
                <CategoryIcon name={vendor.category?.name} className="h-14 w-14" />
                {product.image
                  ? <Image src={product.image} alt="" width={600} height={600} sizes="(max-width: 480px) 42vw, 200px" unoptimized loading="lazy" decoding="async" onError={(event) => { event.currentTarget.style.display = "none"; }} />
                  : null}
                {pill && <span className={`cm-pop-pill${product.ready_now ? " is-now" : ""}`}>
                  {product.ready_now
                    ? <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13.5 2L4 13.5h6.5L9.5 22 20 9.5h-6.5z" /></svg>
                    : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>}
                  {pill}
                </span>}
                {sponsored && <span className="cm-pop-sponsored"><PromotionTag label="Sponsored" /></span>}
                {unavailable && <span className="cm-market-popular-unavailable">{vendor.is_open ? "Currently unavailable" : closedStatusLabel(vendor)}</span>}
              </button>
              <button type="button" data-market-listing-tap="" data-market-listing-type="product" data-market-listing-id={product.id} className="cm-pop-add" aria-label={`Add ${displayName}`} onClick={() => openProduct(index)} disabled={blocked} tabIndex={focusable}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v16M4 12h16" /></svg>
              </button>
            </div>
            <button type="button" data-market-listing-tap="" data-market-listing-type="product" data-market-listing-id={product.id} className="cm-market-popular-info" onClick={() => openProduct(index)} disabled={blocked} tabIndex={focusable}>
              <strong className="cm-market-popular-name">{displayName}</strong>
              <span className="cm-pop-meta">
                <span className="cm-pop-rating">
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l2.9 6.6 7.1.6-5.4 4.7 1.6 7L12 17.3 5.8 20.9l1.6-7L2 9.2l7.1-.6z" /></svg>
                  <b>{rating > 0 ? rating.toFixed(1) : "New"}</b>
                  {reviews > 0 && <em>({formatReviewCount(reviews)})</em>}
                </span>
                <span className="cm-pop-price">{zar(product.price_cents)}</span>
              </span>
            </button>
          </article>
        </div>;
      })}
    </div>
    <div className="cm-market-popular-dots" aria-label="Choose a popular dish">
      {items.map(({ product }, index) => <button
        key={product.id}
        type="button"
        aria-label={`Show ${displayProductName(product.name)}`}
        aria-current={index === activeIndex % items.length}
        onClick={() => goToRef.current(midpoint + index)}
      />)}
    </div>
  </section>;
}


function featuredStoreTopCategories(vendor: Vendor) {
  const categories = new Map<string, { label: string; orderCount: number }>();
  for (const product of vendor.products) {
    const label = product.menu_category.trim();
    if (!product.is_available || !label || label.toLowerCase() === "other") continue;
    const key = label.toLowerCase();
    const current = categories.get(key);
    categories.set(key, {
      label: current?.label ?? label,
      orderCount: (current?.orderCount ?? 0) + product.order_count,
    });
  }
  return [...categories.values()]
    .sort((a, b) => b.orderCount - a.orderCount)
    .slice(0, 3)
    .map(({ label }) => label);
}

function featuredStoreAveragePrepMinutes(vendor: Vendor) {
  const preparationTimes = vendor.products
    .map((product) => product.is_available ? product.prep_minutes : null)
    .filter((minutes): minutes is number => typeof minutes === "number" && Number.isFinite(minutes) && minutes > 0);
  const average = preparationTimes.length
    ? preparationTimes.reduce((total, minutes) => total + minutes, 0) / preparationTimes.length
    : vendor.default_prep_minutes;
  return typeof average === "number" && average > 0 ? Math.round(average) : null;
}

function allStorePrepTime(vendor: Vendor) {
  const average = featuredStoreAveragePrepMinutes(vendor);
  return average === null ? "Prep N/A" : `${Math.max(5, average - 5)}-${average + 5}m`;
}

function PopularNearShopCard({ vendor, sponsored = false }: { vendor: Vendor; sponsored?: boolean }) {
  const prepMinutes = vendor.default_prep_minutes;
  const prepTime = typeof prepMinutes === "number"
    ? `${Math.max(0, prepMinutes - 5)} - ${prepMinutes + 5} minutes`
    : "Prep time unavailable";
  const rating = vendor.popular_shop_rating ?? vendor.average_rating ?? 0;
  return <Link
    className={`cm-popular-near-shop-card${sponsored ? " is-sponsored" : ""}`}
    href={`/v/${vendor.slug}`}
    aria-label={`Open ${vendor.business_name}, rated ${rating === 0 ? "0" : rating.toFixed(1)}, preparation ${prepTime}`}
    data-market-listing-view=""
    data-market-listing-tap=""
    data-market-listing-type="vendor"
    data-market-listing-id={vendor.id}
  >
    <span className="cm-popular-near-shop-avatar">
      <ShopFallbackImage src={vendor.logo} fallbackSrc={SHOP_LOGO_PLACEHOLDER} alt="" width={48} height={48} unoptimized />
    </span>
    {sponsored && <span className="cm-popular-near-shop-sponsored">Ad</span>}
    <strong className="cm-popular-near-shop-name" title={vendor.business_name}>{vendor.business_name}</strong>
    <span className="cm-popular-near-shop-rating">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2.8 2.8 5.7 6.3.9-4.6 4.5 1.1 6.3-5.6-3-5.6 3 1.1-6.3-4.6-4.5 6.3-.9z" /></svg>
      <b>{rating === 0 ? "0" : rating.toFixed(1)}</b>
    </span>
    <span className="cm-popular-near-shop-prep">{prepTime}</span>
  </Link>;
}

function VendorCard({
  vendor,
  sponsored = false,
  featuredEats = false,
  allStoresCard = false,
  favorite = false,
  favoriteLoading = false,
  favoriteSaving = false,
  onToggleFavorite,
  adHref,
  onAdClick,
}: {
  vendor: Vendor;
  sponsored?: boolean;
  featuredEats?: boolean;
  allStoresCard?: boolean;
  favorite?: boolean;
  favoriteLoading?: boolean;
  favoriteSaving?: boolean;
  onToggleFavorite?: (vendorId: string) => void;
  adHref?: string;
  onAdClick?: () => void;
}) {
  const router = useRouter();
  const destination = adHref ?? `/v/${vendor.slug}`;
  const prefetchDestination = () => {
    if (destination.startsWith("/")) router.prefetch(destination);
  };
  const topCategories = featuredEats ? featuredStoreTopCategories(vendor) : [];
  const displayedTopCategories = topCategories.length > 2 && topCategories.join(" · ").length > 24
    ? topCategories.slice(0, 2)
    : topCategories;
  const averagePrepMinutes = featuredEats ? featuredStoreAveragePrepMinutes(vendor) : null;
  const averageRating = vendor.average_rating ?? 0;
  const reviewCount = vendor.review_count ?? 0;
  if (allStoresCard) {
    const categories = [...new Set(vendor.categories.map(({ name }) => name.trim()).filter(Boolean))].slice(0, 2);
    const description = vendor.description?.trim() || categories.join(" · ") || vendor.category?.name || "Local shop";
    const prepTime = allStorePrepTime(vendor);
    const distance = formatDistanceMeters(vendor.distance_m) ?? "Distance unavailable";
    const compactDistance = distance.replace(/ (m|km)$/, "$1");
    const reviewsLabel = reviewCount > 0 ? `${reviewCount.toLocaleString()} reviews` : "No reviews yet";
    return <article className={`cm-vendor-card cm-vendor-card--all-stores${sponsored ? " cm-vendor-card--sponsored" : ""}`} data-market-listing-view="" data-market-listing-type="vendor" data-market-listing-id={vendor.id}>
      <Link data-market-listing-tap="" data-market-listing-type="vendor" data-market-listing-id={vendor.id} className="cm-all-store-card-link" href={destination} aria-label={`Open ${vendor.business_name}`} onPointerEnter={prefetchDestination} onFocus={prefetchDestination} onClick={onAdClick}>
        <div className="cm-all-store-cover">
          <ShopFallbackImage src={vendor.cover} fallbackSrc={shopCoverPlaceholder(vendor.id)} alt="" fill sizes="(max-width: 639px) 32vw, 220px" unoptimized />
        </div>
        <div className="cm-all-store-details">
          <h3 title={vendor.business_name}>{vendor.business_name}</h3>
          <p className="cm-all-store-description" title={description}>{description}</p>
          <div className="cm-all-store-stats">
            <div className="cm-all-store-rating">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2.8 2.8 5.7 6.3.9-4.6 4.5 1.1 6.3-5.6-3-5.6 3 1.1-6.3-4.6-4.5 6.3-.9z" /></svg>
              <strong>{averageRating > 0 ? averageRating.toFixed(1) : "New"}</strong>
              <span title={reviewsLabel} aria-label={reviewsLabel}>{reviewCount.toLocaleString()}</span>
            </div>
            <div className="cm-all-store-meta">
              <span title={`Preparation time: ${prepTime}`}>{prepTime}</span>
              <span title={`Distance: ${distance}`}>{compactDistance}</span>
            </div>
          </div>
          <div className="cm-all-store-location">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></svg>
            <span title={vendor.public_area_label?.trim() || "Location unavailable"}>{vendor.public_area_label?.trim() || "Location unavailable"}</span>
          </div>
          {vendor.promotionLabel && <div className="cm-all-store-promotion"><PromotionTag label={vendor.promotionLabel} /></div>}
        </div>
      </Link>
      <button
        type="button"
        className="cm-all-store-favorite"
        aria-label={favorite ? `Remove ${vendor.business_name} from favourites` : `Add ${vendor.business_name} to favourites`}
        aria-pressed={favorite}
        disabled={favoriteLoading || favoriteSaving || !onToggleFavorite}
        onClick={() => onToggleFavorite?.(vendor.id)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5s-8-4.7-8-10.5a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 5.8-8 10.5-8 10.5z" /></svg>
      </button>
    </article>;
  }
  return <article className={`cm-vendor-card cm-vendor-card--featured${featuredEats ? " cm-vendor-card--eats-featured" : ""}`} data-market-listing-view="" data-market-listing-type="vendor" data-market-listing-id={vendor.id}>
    <Link data-market-listing-tap="" data-market-listing-type="vendor" data-market-listing-id={vendor.id} href={destination} aria-label={`Open ${vendor.business_name}`} onPointerEnter={prefetchDestination} onFocus={prefetchDestination} onClick={onAdClick}>
      <div className="cm-vendor-photo cm-featured-cover">
        <ShopFallbackImage src={vendor.cover} fallbackSrc={shopCoverPlaceholder(vendor.id)} alt="" fill sizes="(max-width: 639px) 300px, 320px" unoptimized />
        {featuredEats
          ? sponsored ? <PromotionTag label="Sponsored" /> : vendor.promotionLabel && <PromotionTag label={vendor.promotionLabel} />
          : sponsored ? <PromotionTag label="Sponsored" /> : vendor.promotionLabel && <PromotionTag label={vendor.promotionLabel} />}
        {!featuredEats && <span className="cm-featured-scrim" aria-hidden="true" />}
        {!featuredEats && !vendor.is_open && <span className="cm-featured-status"><i className="is-closed" />{closedStatusLabel(vendor)}</span>}
        {!featuredEats && <span className="cm-featured-identity">
          <ShopFallbackImage src={vendor.logo} fallbackSrc={SHOP_LOGO_PLACEHOLDER} alt="" width={40} height={40} unoptimized className="cm-featured-logo" />
          <div className="cm-featured-title">
            <h3>{vendor.business_name}</h3>
            <p>{vendor.category?.name ?? "Local favourite"} · {vendor.public_area_label ?? "Lebowakgomo"} · {zar(vendor.minimum_order_cents)} min.</p>
          </div>
        </span>}
      </div>
      {featuredEats ? <div className="cm-eats-featured-details">
        <h3 title={vendor.business_name}>{vendor.business_name}</h3>
        <div className="cm-eats-featured-metadata">
          <span className="cm-eats-featured-rating">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2.8 2.8 5.7 6.3.9-4.6 4.5 1.1 6.3-5.6-3-5.6 3 1.1-6.3-4.6-4.5 6.3-.9z" /></svg>
            <strong>{averageRating > 0 ? averageRating.toFixed(1) : "New"}</strong>
            <span>{reviewCount > 0 ? `${reviewCount.toLocaleString()}+ reviews` : "No reviews yet"}</span>
          </span>
          <span className="cm-eats-featured-prep">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
            {averagePrepMinutes ? `Avg. ${averagePrepMinutes} min prep` : "Prep time unavailable"}
          </span>
        </div>
        {displayedTopCategories.length > 0 && <div className="cm-eats-featured-categories" role="group" aria-label={`Top menu categories: ${displayedTopCategories.join(", ")}`}>
          {displayedTopCategories.map((category, index) => <Fragment key={category}>
            {index > 0 && <span className="cm-eats-featured-category-separator" aria-hidden="true">·</span>}
            <span className="cm-eats-featured-category">{category}</span>
          </Fragment>)}
        </div>}
      </div> : vendor.products.length > 0 && <div className={`cm-featured-items ${vendor.products.length > 3 ? "has-second-row" : ""}`}>
        {vendor.products.slice(0, 6).map((product) => <span key={product.id} className="cm-featured-item">
          <span className="cm-featured-item-image">
            {product.image
              ? <Image src={product.image} alt="" fill sizes="92px" unoptimized />
              : <CategoryIcon name={vendor.category?.name} className="h-8 w-8" />}
          </span>
          <b>{displayProductName(product.name)}</b>
          <strong>{zar(product.price_cents)}</strong>
          {product.track_stock && <StockCount
            count={product.nearby_stock_count ?? product.stock_count ?? 0}
            nearby={product.nearby_stock_count !== null}
          />}
        </span>)}
      </div>}
    </Link>
    {!featuredEats && <button type="button" className="cm-featured-heart" aria-label={`Save ${vendor.business_name}`} aria-pressed="false" onClick={(event) => {
      event.preventDefault();
      const next = event.currentTarget.getAttribute("aria-pressed") !== "true";
      event.currentTarget.setAttribute("aria-pressed", String(next));
    }}>
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><path d="M12 20.5s-8-4.7-8-10.5a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 5.8-8 10.5-8 10.5z"/></svg>
    </button>}
  </article>;
}

type SearchItem = { product: Product; vendor: Vendor };

function SearchSheet({
  catalogueMode,
  localMarketMode,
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
  catalogueMode: boolean;
  localMarketMode: boolean;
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
  const cart = useCart();
  return <section className={`cm-search-overlay ${closing ? "is-closing" : ""}`} role="dialog" aria-modal="true" aria-label={localMarketMode ? "Search fresh market produce" : "Search local menus"}>
    <div className="cm-search-toolbar">
      <label className="cm-search-field">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.5 4.5" /></svg>
        <input autoFocus type="search" value={query} onChange={(event) => onQueryChange(event.target.value)} placeholder={localMarketMode ? "Search fruit, vegetables or bundles" : "Search food, shops or categories"} aria-label={localMarketMode ? "Search fresh market produce" : "Search food, shops or categories"} />
        {query && <button type="button" aria-label="Clear search" onClick={() => onQueryChange("")}>×</button>}
      </label>
      <button className="cm-search-cancel" type="button" onClick={onClose}>Cancel</button>
    </div>
    <div className="cm-search-content">
      <section className="cm-search-browse">
        <h2>Shop</h2>
        <div className="cm-search-category-list" aria-label={catalogueMode ? "Shop categories" : "Shop food categories"}>
          {categories.map((item) => (
            <button key={item.slug} type="button" className={`cm-search-category ${selectedCategories.includes(item.name) ? "is-active" : ""}`} aria-pressed={selectedCategories.includes(item.name)} onClick={() => onSelectCategory(item.name)}>
              <CategoryIcon name={item.name} className="h-4 w-4" />{item.name}
            </button>
          ))}
        </div>
      </section>
      <section className="cm-search-popular">
        <div className="cm-search-heading">
          <div><h2>{query ? "Search results" : localMarketMode ? "Fresh from local markets" : popularItemsAvailable ? "Popular right now" : catalogueMode ? "Shop products" : "Menu items"}</h2><p>{query ? localMarketMode ? "Matching fruit, vegetables and bundles" : catalogueMode ? "Matching products from local shops" : "Matching dishes from local menus" : localMarketMode ? "Produce listings from local market sellers" : popularItemsAvailable ? "Top sellers from completed orders" : "Popularity data could not load; showing menu items."}</p></div>
          <span>{items.length}</span>
        </div>
        {items.length ? <div className="cm-search-results">
          {items.map(({ product, vendor }) => {
            const itemName = localMarketMode && product.local_market_category_name
              ? product.local_market_category_name
              : displayProductName(product.name);
            const itemDescription = localMarketMode
              ? product.market_bundle_type ? localMarketBundleLabel({
                market_bundle_type: product.market_bundle_type,
                market_bundle_value: product.market_bundle_value,
                market_bundle_unit: product.market_bundle_unit,
              }) : ""
              : product.description || vendor.business_name;
            const listingTracking = {
              "data-market-listing-view": "",
              "data-market-listing-type": "product",
              "data-market-listing-id": product.id,
              "data-market-listing-tap": "",
            };
            const content = <>
              <span className="cm-search-product-image">
                {product.image ? <Image src={product.image} alt="" fill sizes="76px" unoptimized /> : <CategoryIcon name={vendor.category?.name} className="h-8 w-8" />}
              </span>
              <span className="cm-search-product-info">
                <strong>{itemName}</strong>
                <span className="cm-search-product-description">{itemDescription}</span>
                {!localMarketMode && <small>{vendor.business_name} · {vendor.category?.name ?? "Local favourite"}</small>}
                {product.order_count > 0 && <small className="cm-search-product-popularity">{product.order_count} sold</small>}
                {!localMarketMode && product.track_stock && <StockCount
                  count={product.nearby_stock_count ?? product.stock_count ?? 0}
                  nearby={product.nearby_stock_count !== null}
                />}
              </span>
              <span className="cm-search-product-price">{zar(product.price_cents)}</span>
            </>;
            return localMarketMode
              ? <button
                {...listingTracking}
                type="button"
                className="cm-search-product cm-local-market-search-result"
                key={product.id}
                disabled={!vendor.is_open || !product.is_available || !productInStock(product)}
                onClick={() => cart.openOptions(product.id)}
              >{content}</button>
              : <Link {...listingTracking} className="cm-search-product" href={`/v/${vendor.slug}/i/${product.id}`} key={product.id}>{content}</Link>;
          })}
        </div> : <div className="cm-search-empty"><CategoryIcon name="All" className="h-7 w-7" /><p>{localMarketMode ? "No fresh market listings match this search." : query ? catalogueMode ? "No matching shop products. Try another search or category." : "No matching menu items. Try another search or category." : "No completed menu sales to rank yet."}</p></div>}
      </section>
    </div>
  </section>;
}

const normalizeText = (value: string | null | undefined) =>
  (value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const productInStock = (product: Product) =>
  !product.track_stock || (product.stock_count ?? 0) > 0 || (product.nearby_stock_count ?? 0) > 0;

// Does this product match the top-level service/category (no department chip selected)?
function productMatchesBrowseLabels(product: Product, labels: string[], wantsLiquor: boolean) {
  const catalogueDepartment = normalizeText(product.catalogue_department_name);
  const catalogueCategory = normalizeText(product.catalogue_category_name);
  const catalogueSubcategory = normalizeText(product.catalogue_subcategory_name);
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
        || catalogueSubcategory.includes(normalizedLabel)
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
  useMarketListingAnalytics();
  const router = useRouter();
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [shopVisibility, setShopVisibility] = useState<ShopVisibilitySlot[]>([]);
  const [sponsoredListings, setSponsoredListings] = useState<SponsoredListingCampaign[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [categoryStoreFilters, setCategoryStoreFilters] = useState<Set<CategoryStoreFilter>>(() => new Set());
  const [query, setQuery] = useState("");
  const [area, setArea] = useState("Lebowakgomo");
  const [filter, setFilter] = useState<MarketFilter>("all");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [reloadCount, setReloadCount] = useState(0);
  const [popularItemsAvailable, setPopularItemsAvailable] = useState(false);
  const [homeSections, setHomeSections] = useState<HomepageSectionConfig[] | null>(null);
  const [homePlacements, setHomePlacements] = useState<HomepagePlacementConfig[]>([]);
  const [searchSheet, setSearchSheet] = useState<"closed" | "open" | "closing">("closed");
  const [shopListCount, setShopListCount] = useState<number | null>(null);
  const [shopListSummaryError, setShopListSummaryError] = useState("");
  const [favoriteVendorIds, setFavoriteVendorIds] = useState<Set<string>>(() => new Set());
  const [favoriteVendorIdsReady, setFavoriteVendorIdsReady] = useState(false);
  const [favoriteSavingVendorIds, setFavoriteSavingVendorIds] = useState<Set<string>>(() => new Set());
  const [favoriteError, setFavoriteError] = useState("");
  const [activeBrowseCategory, setActiveBrowseCategory] = useState(initialCategory);
  const [activeBrowseService, setActiveBrowseService] = useState(initialService);
  const [activeBrowseDepartment, setActiveBrowseDepartment] = useState<{ id: string; slug: string; name: string; parent_id: string | null } | null>(null);
  const [catalogueCategory, setCatalogueCategory] = useState("All items");
  const [availableShopGroups, setAvailableShopGroups] = useState<string[] | null>(null);
  const [shopDepartmentSelected, setShopDepartmentSelected] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [headerScrolled, setHeaderScrolled] = useState(false);
  const [homeStickyVisible, setHomeStickyVisible] = useState(false);
  const serviceTilesRef = useRef<HTMLElement | null>(null);
  const marketCacheUrlRef = useRef("/api/market");
  const closeTimer = useRef<number | null>(null);
  const trackedSponsoredListings = useRef(new Set<string>());
  const refreshMarket = useCallback(() => setReloadCount((count) => count + 1), []);
  const pollMarket = useCallback(async (signal: AbortSignal) => {
    void signal;
    refreshMarket();
  }, [refreshMarket]);
  usePolling(pollMarket, 60_000, !loading, false);
  useEffect(() => {
    let active = true;
    const url = "/api/campaign-placements";
    const cached = peekCachedJson<{ placements?: HomepagePlacementConfig[]; sections?: HomepageSectionConfig[] }>(url, MARKET_CONTENT_CACHE_POLICY);
    if (cached) {
      setHomePlacements(cached.placements ?? []);
      setHomeSections(cached.sections ?? []);
    }
    void cachedFetch(url, undefined, MARKET_CONTENT_CACHE_POLICY).then(async (response) => {
      const body = await response.json() as { placements?: HomepagePlacementConfig[]; sections?: HomepageSectionConfig[]; error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not load homepage placement settings.");
      if (!active) return;
      setHomePlacements(body.placements ?? []);
      setHomeSections(body.sections ?? []);
    }).catch((error: unknown) => {
      if (active) console.error("Could not load homepage placement settings.", error);
    });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (browseMode) {
      setSponsoredListings([]);
      return;
    }
    let active = true;
    const url = "/api/ad-campaigns?placement=sponsored_listing";
    const cached = peekCachedJson<{ campaigns?: SponsoredListingCampaign[] }>(url, SPONSORED_LISTING_CACHE_POLICY);
    if (cached) setSponsoredListings(cached.campaigns ?? []);
    void cachedFetch(url, undefined, SPONSORED_LISTING_CACHE_POLICY)
      .then(async (response) => {
        const body = await response.json() as { campaigns?: SponsoredListingCampaign[]; error?: string };
        if (!response.ok) throw new Error(body.error ?? "Could not load sponsored listings.");
        if (!Array.isArray(body.campaigns)) throw new Error("Sponsored listings response was invalid.");
        return body.campaigns;
      })
      .then((campaigns) => { if (active) setSponsoredListings(campaigns); })
      .catch((error: unknown) => {
        if (active) console.error("Could not load sponsored listings.", error);
      });
    return () => { active = false; };
  }, [browseMode]);
  useEffect(() => {
    for (const campaign of sponsoredListings) {
      if (!vendors.some((vendor) => vendor.id === campaign.merchant_id)
        || trackedSponsoredListings.current.has(campaign.id)) continue;
      trackedSponsoredListings.current.add(campaign.id);
      void fetch(`/api/ad-campaigns/${campaign.id}/track`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "impression" }),
      }).catch((error: unknown) => console.error("Could not track sponsored listing impression.", error));
    }
  }, [sponsoredListings, vendors]);
  useEffect(() => {
    if (browseMode) return;
    let active = true;
    const loadFavoriteVendors = async () => {
      try {
        await ensureCustomerSession();
        const response = await fetch("/api/customer/favorites", { cache: "no-store" });
        const result = await response.json() as { vendorIds?: string[]; error?: string };
        if (!response.ok) throw new Error(result.error ?? "Could not load saved shops.");
        if (!Array.isArray(result.vendorIds) || !result.vendorIds.every((id) => typeof id === "string")) {
          throw new Error("Saved shops response was invalid.");
        }
        if (active) {
          setFavoriteVendorIds(new Set(result.vendorIds));
          setFavoriteError("");
        }
      } catch (reason) {
        if (active) {
          setFavoriteError(reason instanceof Error ? reason.message : "Could not load saved shops.");
          console.error("Could not load saved shops.", reason);
        }
      } finally {
        if (active) setFavoriteVendorIdsReady(true);
      }
    };
    void loadFavoriteVendors();
    return () => { active = false; };
  }, [browseMode]);
  const toggleVendorFavorite = useCallback(async (vendorId: string) => {
    if (favoriteSavingVendorIds.has(vendorId)) return;
    const shouldFavorite = !favoriteVendorIds.has(vendorId);
    setFavoriteSavingVendorIds((current) => new Set(current).add(vendorId));
    setFavoriteError("");
    try {
      await ensureCustomerSession();
      const response = await fetch(`/api/customer/favorites/${vendorId}`, {
        method: shouldFavorite ? "POST" : "DELETE",
      });
      const result = await response.json() as { isFavorite?: boolean; error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not update this saved shop.");
      if (typeof result.isFavorite !== "boolean") throw new Error("Saved shop response was invalid.");
      setFavoriteVendorIds((current) => {
        const next = new Set(current);
        if (result.isFavorite) next.add(vendorId);
        else next.delete(vendorId);
        return next;
      });
    } catch (reason) {
      setFavoriteError(reason instanceof Error ? reason.message : "Could not update this saved shop.");
      console.error("Could not update saved shop status.", reason);
    } finally {
      setFavoriteSavingVendorIds((current) => {
        const next = new Set(current);
        next.delete(vendorId);
        return next;
      });
    }
  }, [favoriteSavingVendorIds, favoriteVendorIds]);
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
  const toggleCategoryStoreFilter = useCallback((name: CategoryStoreFilter) => {
    setCategoryStoreFilters((current) => {
      const next = new Set(current);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }, []);
  useEffect(() => {
    if (selectedCategories.length === 0) setCategoryStoreFilters(new Set());
  }, [selectedCategories.length]);

  const openSearch = useCallback(() => {
    if (catalogueMode) {
      document.querySelector<HTMLInputElement>(".cm-catalogue-search-input")?.focus();
      return;
    }
    if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
    setSearchSheet("open");
  }, [catalogueMode]);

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
    let marketLoadId = 0;
    const load = async (lat?: number, lng?: number, savedLabel?: string, isCurrentLocation?: boolean, accuracy?: number) => {
      const currentLoadId = ++marketLoadId;
      let timeoutId: number | null = null;
      try {
        if (lat !== undefined && lng !== undefined) {
          try { localStorage.setItem("freshamade-location", JSON.stringify({ lat, lng, accuracy, label: savedLabel, isCurrentLocation })); } catch { /* Location storage is optional. */ }
        }
        const params = lat !== undefined && lng !== undefined
          ? `?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`
          : "";
        const url = `/api/market${params}`;
        marketCacheUrlRef.current = url;
        const controller = new AbortController();
        timeoutId = window.setTimeout(() => controller.abort(), MARKET_REQUEST_TIMEOUT_MS);
        const result = await cachedFetch(url, { signal: controller.signal }, MARKET_CACHE_POLICY);
        if (!result.ok) {
          const errorBody = await result.json().catch(() => null) as { error?: string } | null;
          throw new Error(errorBody?.error ?? "Could not load local shops.");
        }
        const body = await result.json() as { vendors: Vendor[]; categories?: Category[]; area?: string; popularItemsAvailable?: boolean; shopVisibility?: ShopVisibilitySlot[] };
        if (active && currentLoadId === marketLoadId) {
          setLoadError("");
          setVendors(body.vendors);
          setShopVisibility(body.shopVisibility ?? []);
          setCategories(body.categories ?? []);
          setPopularItemsAvailable(body.popularItemsAvailable ?? true);
          setArea(savedLabel ?? body.area ?? (lat !== undefined && lng !== undefined ? "Near you" : "Lebowakgomo"));
        }
      } catch (reason) {
        if (active && currentLoadId === marketLoadId) {
          setVendors([]);
          setShopVisibility([]);
          setPopularItemsAvailable(false);
          const timedOut = reason instanceof Error && (reason.name === "AbortError" || reason.name === "TimeoutError");
          setLoadError(timedOut
            ? "Local shops are taking too long to load. Check your connection and try again."
            : reason instanceof Error ? reason.message : "Could not load local shops. Check your connection and try again.");
        }
      } finally {
        if (timeoutId !== null) window.clearTimeout(timeoutId);
        if (active && currentLoadId === marketLoadId) setLoading(false);
      }
    };
    let locationChanged = false;
    const onLocationUpdated = (event: Event) => {
      locationChanged = true;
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
    const cachedUrl = savedLocation
      ? `/api/market?lat=${encodeURIComponent(savedLocation.lat)}&lng=${encodeURIComponent(savedLocation.lng)}`
      : "/api/market";
    const cachedMarket = peekCachedJson<{
      vendors?: Vendor[];
      categories?: Category[];
      area?: string;
      popularItemsAvailable?: boolean;
      shopVisibility?: ShopVisibilitySlot[];
    }>(cachedUrl, MARKET_CACHE_POLICY);
    if (cachedMarket) {
      setLoadError("");
      setVendors(cachedMarket.vendors ?? []);
      setShopVisibility(cachedMarket.shopVisibility ?? []);
      setCategories(cachedMarket.categories ?? []);
      setPopularItemsAvailable(cachedMarket.popularItemsAvailable ?? true);
      setArea(savedLocation?.label ?? cachedMarket.area ?? (savedLocation ? "Near you" : "Lebowakgomo"));
      setLoading(false);
    }
    window.addEventListener("freshmade:location-updated", onLocationUpdated);
    if (savedLocation) void load(savedLocation.lat, savedLocation.lng, savedLocation.label, savedLocation.isCurrentLocation, savedLocation.accuracy);
    else {
      void load();
      if (navigator.geolocation) {
        try {
          navigator.geolocation.getCurrentPosition(({ coords }) => {
            if (!active || locationChanged) return;
            void load(coords.latitude, coords.longitude, "Near you", false, coords.accuracy);
          }, (reason) => {
            if (active && reason.code !== 1) {
              console.warn("Could not determine the device location; showing the default market area.", reason);
            }
          }, { enableHighAccuracy: false, maximumAge: 300_000, timeout: 10_000 });
        } catch (reason) {
          console.warn("Could not request the device location; showing the default market area.", reason);
        }
      }
    }
    return () => {
      active = false;
      window.removeEventListener("freshmade:location-updated", onLocationUpdated);
    };
  }, [reloadCount]);

  useEffect(() => subscribeClientReadCache((url, scope) => {
    if (scope !== "public" || url !== marketCacheUrlRef.current) return;
    const cached = peekCachedJson<{
      vendors?: Vendor[];
      categories?: Category[];
      area?: string;
      popularItemsAvailable?: boolean;
      shopVisibility?: ShopVisibilitySlot[];
    }>(url, MARKET_CACHE_POLICY);
    if (!cached) return;
    setLoadError("");
    setVendors(cached.vendors ?? []);
    setShopVisibility(cached.shopVisibility ?? []);
    setCategories(cached.categories ?? []);
    setPopularItemsAvailable(cached.popularItemsAvailable ?? true);
    setArea(cached.area ?? "Lebowakgomo");
    setLoading(false);
  }), []);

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
      const group = params.get("g");
      if (catalogueMode && group) {
        const groupTab = SHOP_SERVICE_TABS.find((tab) => tab.group === group);
        if (groupTab) {
          setCatalogueCategory(groupTab.filter);
          setActiveBrowseCategory(groupTab.category);
          setActiveBrowseService(groupTab.category ? marketplaceServiceForCategory(groupTab.category)?.id : undefined);
        }
      } else {
        setActiveBrowseCategory(params.get("category") ?? undefined);
        setActiveBrowseService(params.get("service") ?? undefined);
      }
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
    syncFromHistory();
    window.addEventListener("popstate", syncFromHistory);
    return () => window.removeEventListener("popstate", syncFromHistory);
  }, [browseMode, categories, catalogueMode]);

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
  const browseCategoryOptions = catalogueMode
    ? categories.filter((category) => SHOP_BROWSE_CATEGORIES.has(category.slug))
    : browseService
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
      || department.id === activeBrowseDepartment.parent_id
      || department.subcategories?.some((category) =>
        category.id === activeBrowseDepartment.id
        || category.id === activeBrowseDepartment.parent_id
        || category.subcategories?.some((subcategory) => subcategory.id === activeBrowseDepartment.id)))
    : browseService?.id === "liquor" && browseDepartmentOptions.length === 1
      ? browseDepartmentOptions[0]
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
    if (product.local_market_category_id) return "local-markets";
    const catalogueDepartment = normalizeText(product.catalogue_department_name);
    const catalogueCategory = normalizeText(product.catalogue_category_name);
    const catalogueSubcategory = normalizeText(product.catalogue_subcategory_name);
    if (isHubblyBrowseProduct(product)) return "hubbly";
    if (/liquor|alcohol|beer|cider|wine|spirits/.test(`${catalogueDepartment} ${catalogueCategory} ${catalogueSubcategory}`)
      || isAlcoholicProduct(product.menu_category, product.name)) return "liquor";
    if (/fresh produce|garden|plant|nursery/.test(`${catalogueDepartment} ${catalogueCategory} ${catalogueSubcategory}`)) return "gardens";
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
        if (activeBrowseDepartment && !productMatchesBrowseDepartment(product, activeBrowseDepartment)) return false;
        return true;
      });
      return products.length ? [{ ...vendor, products }] : [];
    });
  }, [activeBrowseCategory, activeBrowseDepartment, browseCategoryIds, browseCategoryLabels, browseMode, browseService, isBrowseScoped, productService, vendors]);

  const scopedVendorsIgnoringStock = useMemo(() => scopeMatchingVendors(false), [scopeMatchingVendors]);
  const scopedVendors = useMemo(() => scopeMatchingVendors(true), [scopeMatchingVendors]);

  const visible = useMemo(() => scopedVendors.flatMap((vendor) => {
    const products = browseMode
      ? vendor.products
      : filterMarketplaceProductsByCategories(vendor.products, selectedCategories);
    if (!browseMode && products.length === 0) return [];
    const visibleVendor = products === vendor.products ? vendor : { ...vendor, products };
    const matchesCategory = browseMode ? matchesSelectedCategories(vendor) : true;
    const matchesOffer = filter === "all" || products.some((product) => Boolean(product.promotionLabel));
    const text = `${vendor.business_name} ${vendor.description ?? ""} ${products.map((item) => `${item.name} ${item.description ?? ""} ${item.promotionLabel ?? ""}`).join(" ")} ${vendor.category?.name ?? ""} ${vendor.promotionLabel ?? ""}`.toLowerCase();
    return matchesCategory && matchesOffer && text.includes(query.trim().toLowerCase()) ? [visibleVendor] : [];
  }), [browseMode, filter, matchesSelectedCategories, query, scopedVendors, selectedCategories]);
  const categoryStoreResults = useMemo(() => visible.filter((vendor) => {
    if (categoryStoreFilters.has("offers")
      && !vendor.promotionLabel
      && !vendor.products.some((product) => Boolean(product.promotionLabel))) return false;
    if (categoryStoreFilters.has("under30")) {
      const prepMinutes = featuredStoreAveragePrepMinutes(vendor);
      if (prepMinutes === null || prepMinutes > 30) return false;
    }
    if (categoryStoreFilters.has("topRated") && (vendor.average_rating ?? 0) < 4.5) return false;
    return true;
  }).sort((a, b) => {
    return compareVendorRank(a, b) || (categoryStoreFilters.has("topRated")
      ? (b.average_rating ?? 0) - (a.average_rating ?? 0)
      : 0);
  }), [categoryStoreFilters, visible]);
  const categoryOffersActive = filter === "offers" || categoryStoreFilters.has("offers");
  const todayDealProducts = useMemo(() => {
    const seenProductIds = new Set<string>();
    return visible.flatMap((vendor) => vendor.products
      .filter((product) => {
        if (!product.promotionLabel || seenProductIds.has(product.id)) return false;
        seenProductIds.add(product.id);
        return true;
      })
      .map((product) => ({ product, vendor })));
  }, [visible]);
  const browseScopeHasMatchingItems = browseMode && isBrowseScoped && scopedVendorsIgnoringStock.length > 0;
  const browseScopeHasStock = browseMode && isBrowseScoped && scopedVendors.length > 0;

  const searchCategories = browseMode ? browseCategoryOptions : categories;
  const searchItems = useMemo(() => scopedVendors.flatMap((vendor) => vendor.products.map((product) => ({ product, vendor })))
    .filter(({ product, vendor }) => {
      const localMarketSearch = browseService?.id === "local-markets";
      const searchText = localMarketSearch
        ? `${product.local_market_category_name ?? ""} ${product.local_market_parent_category_name ?? ""} ${product.market_bundle_value ?? ""} ${product.market_bundle_unit ?? ""}`.toLowerCase()
        : `${product.name} ${product.description ?? ""} ${vendor.business_name} ${vendor.description ?? ""} ${vendor.category?.name ?? ""}`.toLowerCase();
      const matchesSearchCategories = catalogueMode
        ? selectedCategories.length === 0 || selectedCategories.some((category) => matchesShopCatalogueCategory({
          name: product.name,
          departmentName: product.catalogue_department_name,
          categoryName: product.catalogue_category_name,
        }, category))
        : browseMode
          ? matchesSelectedCategories(vendor)
          : filterMarketplaceProductsByCategories([product], selectedCategories).length > 0;
      return (!catalogueMode || product.catalogue_department_id !== null)
        && matchesSearchCategories
        && (query.trim() !== "" || !popularItemsAvailable || product.order_count > 0 || localMarketSearch)
        && searchText.includes(query.trim().toLowerCase());
    })
    .sort((a, b) => (b.product.order_count ?? 0) - (a.product.order_count ?? 0) || a.product.name.localeCompare(b.product.name))
    .slice(0, 40), [browseMode, browseService?.id, catalogueMode, matchesSelectedCategories, popularItemsAvailable, query, scopedVendors, selectedCategories]);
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
    .sort((a, b) => compareProductRank(a.product, b.product))
    .slice(0, 10), [browseMode, productService, visible]);
  const localMarketItems = useMemo(() => vendors.flatMap((vendor) => vendor.products
    .filter((product) => product.local_market_category_id && product.is_available && productInStock(product))
    .map((product) => ({ product, vendor }))), [vendors]);
  const localMarketBrowseItems = useMemo(() => localMarketItems.filter(({ product }) => {
    if (browseService?.id === "local-markets" && activeBrowseDepartment
      && product.local_market_category_id !== activeBrowseDepartment.id
      && product.local_market_parent_category_id !== activeBrowseDepartment.id) return false;
    const searchText = normalizeText([
      product.local_market_category_name,
      product.local_market_parent_category_name,
      product.market_bundle_unit,
    ].filter(Boolean).join(" "));
    return !query.trim() || searchText.includes(normalizeText(query));
  }), [activeBrowseDepartment, browseService?.id, localMarketItems, query]);
  const freshPoultryItems = useMemo(() => vendors.flatMap((vendor) => vendor.products
    .filter((product) => product.is_available && productInStock(product)
      && (product.livestock_category_slug === "live-chicken"
        || (!product.livestock_category_id && productService(product, vendor) === "chicks")))
    .map((product) => ({ product, vendor })))
    .sort((a, b) => b.product.order_count - a.product.order_count || a.product.name.localeCompare(b.product.name))
    .slice(0, 20), [productService, vendors]);
  const featuredStores = useMemo(() => visible
    .slice()
    .sort((a, b) => compareVendorRank(a, b)
      || Number(b.is_open) - Number(a.is_open)
      || Number(Boolean(b.promotionLabel)) - Number(Boolean(a.promotionLabel))
      || b.products.reduce((sum, product) => sum + product.order_count, 0) - a.products.reduce((sum, product) => sum + product.order_count, 0))
    .slice(0, 7), [visible]);
  const popularShopCards = useMemo<SponsoredVendorItem[]>(() => {
    const paidVendorIds = new Set<string>();
    const paidCards = shopVisibility.flatMap((slot) => {
      if (slot.type !== "featured_store_card" || slot.anchor_section_id !== "popular_shops_near_you"
        || paidVendorIds.has(slot.vendor_id)) return [];
      const vendor = vendors.find((item) => item.id === slot.vendor_id);
      if (!vendor) return [];
      paidVendorIds.add(vendor.id);
      return [{ vendor, sponsored: true }];
    }).slice(0, 2);
    const paidIds = new Set(paidCards.map(({ vendor }) => vendor.id));
    const organicCount = Math.max(0, 10 - paidCards.length);
    const organicCards = visible
      .slice()
      .sort(comparePopularShopRank)
      .filter((vendor) => !paidIds.has(vendor.id))
      .slice(0, organicCount)
      .map((vendor) => ({ vendor, sponsored: false }));
    return [...paidCards, ...organicCards];
  }, [shopVisibility, vendors, visible]);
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
  const quickPickCategories = FOOD_CATEGORY_SLUGS
    .map((slug) => categories.find((category) => category.slug === slug))
    .filter((category): category is Category => Boolean(category));
  const homeOrder = useMemo(() => resolveHomepageSectionOrder(homeSections), [homeSections]);
  const homeSectionDisplayOrder = useMemo(() => {
    const leadingSections: HomepageSectionId[] = ["hero", "quick_picks", "popular_near_you", "featured_stores"];
    const leading = leadingSections.filter((sectionId) => homeOrder.includes(sectionId));
    const middle = homeOrder.filter((sectionId) => !leadingSections.includes(sectionId) && sectionId !== "all_stores");
    const ending = homeOrder.filter((sectionId) => sectionId === "all_stores");
    return [...leading, ...middle, ...ending];
  }, [homeOrder]);
  const categoryStoreCards = vendorCardsForSection(
    "all_stores",
    categoryStoreResults,
    categoryStoreResults.length + sponsoredVendorsAt("all_stores").length,
  );
  const visibleHomePlacements = useMemo(() => homepageCampaignPlacements(homePlacements), [homePlacements]);
  const missingPlacementAnchors = useMemo(() => missingHomepagePlacementAnchors(visibleHomePlacements, homeOrder), [homeOrder, visibleHomePlacements]);
  useEffect(() => {
    for (const placement of missingPlacementAnchors) {
      console.error(`Campaign placement ${placement.id} references missing homepage anchor ${placement.anchor_section_id}.`);
    }
  }, [missingPlacementAnchors]);
  function placementsAt(sectionId: HomepageSectionId, position: "inside" | "after") {
    return placementsAtHomepageAnchor(visibleHomePlacements, homeOrder, sectionId, position)
      .map((placement) => {
        const adPlacement = placement.placement_type as "mid_banner" | "thin_strip" | "featured_partner_spotlight";
        return <AdCampaignSlots key={placement.id} placement={adPlacement} />;
      });
  }
  function sponsoredProductsAt(sectionId: HomepageSectionId): SponsoredProductItem[] {
    const seen = new Set<string>();
    const visibilityItems = shopVisibility.filter((slot) => (slot.type === "sponsored_product" || (slot.type === "sponsored_collection" && sectionId === "sponsored_collection_anchor"))
      && slot.anchor_section_id === sectionId)
      .flatMap((slot) => {
        if (!slot.product_id || seen.has(slot.product_id)) return [];
        const vendor = vendors.find((item) => item.id === slot.vendor_id);
        const product = vendor?.products.find((item) => item.id === slot.product_id);
        if (!vendor || !product || !product.is_available || !productInStock(product)) return [];
        seen.add(product.id);
        return [{ product, vendor }];
      });
    const listingItems = sponsoredListings.flatMap((campaign) => {
      if (campaign.target_type !== "menu_item" || !campaign.target_item_id || seen.has(campaign.target_item_id)) return [];
      const vendor = vendors.find((item) => item.id === campaign.merchant_id);
      const product = vendor?.products.find((item) => item.id === campaign.target_item_id);
      if (!vendor || !product || !product.is_available || !productInStock(product)
        || !sponsoredListingMatchesProductSection(campaign, sectionId, product, vendor)) return [];
      seen.add(product.id);
      return [{
        product,
        vendor,
        sponsored: true,
        adHref: adCampaignHref({ ...campaign, vendors: { slug: vendor.slug } }),
        onAdClick: () => trackAdCampaignClick(campaign.id),
      }];
    });
    return [...visibilityItems, ...listingItems];
  }
  function sponsoredListingCategory(campaign: SponsoredListingCampaign) {
    const slug = campaign.category_slug?.trim().toLowerCase();
    if (!slug) return null;
    const category = categories.find((item) => item.slug === slug);
    return {
      labels: [category?.name ?? slug.replace(/[-_]+/g, " ")],
      ids: category?.categoryIds ?? [],
    };
  }
  function sponsoredListingMatchesProductSection(
    campaign: SponsoredListingCampaign,
    sectionId: HomepageSectionId,
    product: Product,
    vendor: Vendor,
  ) {
    const category = sponsoredListingCategory(campaign);
    if (category) {
      const isFoodRoot = ["food", ...FOOD_CATEGORY_SLUGS].includes(campaign.category_slug?.trim().toLowerCase() ?? "");
      if (!(isFoodRoot && ["popular_near_you", "food_near_you", "from_local_menus"].includes(sectionId))
        && !productMatchesMarketplaceCategory(product, category.labels)) return false;
    }
    if (sectionId === "popular_near_you" || sectionId === "food_near_you" || sectionId === "from_local_menus") {
      return productService(product, vendor) === "food";
    }
    if (sectionId === "kotas_near_you") return productMatchesMarketplaceCategory(product, ["Kotas"]);
    if (sectionId === "wings") return productMatchesMarketplaceCategory(product, ["Wings"]);
    if (sectionId === "fresh_bakes") return productMatchesMarketplaceCategory(product, ["Baked"]);
    if (sectionId === "gardens_local_market") return productMatchesMarketplaceCategory(product, ["Garden"]);
    if (sectionId === "sponsored_collection_anchor") return /braai|grill|meat|wings|kota/i.test(`${product.name} ${product.menu_category}`);
    return false;
  }
  function sponsoredVendorsAt(sectionId: HomepageSectionId): SponsoredVendorItem[] {
    const seen = new Set<string>();
    const visibilityVendors = shopVisibility.filter((slot) => slot.type === "featured_store_card" && slot.anchor_section_id === sectionId)
      .flatMap((slot) => {
        if (seen.has(slot.vendor_id)) return [];
        const vendor = vendors.find((item) => item.id === slot.vendor_id);
        if (!vendor) return [];
        seen.add(vendor.id);
        return [{ vendor }];
      });
    const listingVendors = sponsoredListings.flatMap((campaign) => {
      if (seen.has(campaign.merchant_id)) return [];
      const vendor = vendors.find((item) => item.id === campaign.merchant_id);
      if (!vendor || !sponsoredListingMatchesVendorSection(campaign, sectionId, vendor)) return [];
      seen.add(vendor.id);
      return [{
        vendor,
        sponsored: true,
        adHref: adCampaignHref({ ...campaign, vendors: { slug: vendor.slug } }),
        onAdClick: () => trackAdCampaignClick(campaign.id),
      }];
    });
    return [...visibilityVendors, ...listingVendors];
  }
  function sponsoredListingMatchesVendorSection(campaign: SponsoredListingCampaign, sectionId: HomepageSectionId, vendor: Vendor) {
    const category = sponsoredListingCategory(campaign);
    if (category) return vendorMatchesMarketplaceCategory(vendor, category.labels, category.ids);
    if (sectionId === "food_near_you") return vendorHomeService(vendor) === "food";
    return sectionId === "featured_stores" || sectionId === "all_stores";
  }
  function productCardsForSection(sectionId: HomepageSectionId, organic: SponsoredProductItem[], maxCards = 20) {
    const sponsored = sponsoredProductsAt(sectionId);
    if (!sponsored.length) return organic.slice(0, maxCards);
    const paidCount = Math.min(sponsored.length, maxCards);
    const organicCount = Math.max(0, maxCards - paidCount);
    const sponsoredIds = new Set(sponsored.map(({ product }) => product.id));
    return insertSponsored(
      organic.filter(({ product }) => !sponsoredIds.has(product.id)).slice(0, organicCount),
      sponsored.slice(0, paidCount),
    );
  }
  function vendorCardsForSection(sectionId: HomepageSectionId, organic: Vendor[], maxCards: number): SponsoredVendorItem[] {
    const rankedOrganic = organic.slice().sort(compareVendorRank);
    const sponsored = sponsoredVendorsAt(sectionId);
    if (!sponsored.length) return rankedOrganic.slice(0, maxCards).map((vendor) => ({ vendor, sponsored: false }));
    const paidCount = Math.min(sponsored.length, maxCards);
    const organicCount = Math.max(0, maxCards - paidCount);
    const sponsoredIds = new Set(sponsored.map(({ vendor }) => vendor.id));
    const organicCards: SponsoredVendorItem[] = organic
      .slice()
      .sort(compareVendorRank)
      .filter((vendor) => !sponsoredIds.has(vendor.id))
      .slice(0, organicCount)
      .map((vendor) => ({ vendor, sponsored: false }));
    const sponsoredCards = sponsored.slice(0, paidCount);
    return insertSponsored(
      organicCards,
      sponsoredCards,
    );
  }
  function sponsoredSectionContent(sectionId: HomepageSectionId) {
    const products = sponsoredProductsAt(sectionId);
    const stores = sponsoredVendorsAt(sectionId);
    if (!products.length && !stores.length) return null;
    return <section className="cm-section cm-sponsored-listings" aria-label="Sponsored listings">
      {products.length > 0 && <div className="cm-dish-rail">{products.map(({ product, vendor, adHref, onAdClick }, index) => <ProductCard key={`${product.id}:${index}`} product={product} vendor={vendor} sponsored adHref={adHref} onAdClick={onAdClick} />)}</div>}
      {stores.length > 0 && <div className="cm-vendor-rail">{stores.map(({ vendor, adHref, onAdClick }, index) => <VendorCard key={`${vendor.id}:${index}`} vendor={vendor} sponsored adHref={adHref} onAdClick={onAdClick} />)}</div>}
    </section>;
  }
  function homeSectionContent(sectionId: HomepageSectionId) {
    if (sectionId === "hero") return <PromotionBanners />;
    if (sectionId === "quick_picks") return null;
    if (sectionId === "popular_near_you") {
      const items = productCardsForSection("popular_near_you", popularItems, 10);
      return popularShopCards.length > 0 || items.length > 0 ? <>
        {popularShopCards.length > 0 && <section className="cm-section cm-popular-near-shops" aria-label="Popular near you shops">
          <div className="cm-section-heading"><h2>Popular near you</h2><span>{popularShopCards.length} shops</span></div>
          <div className="cm-popular-near-shops-rail">
            {popularShopCards.map(({ vendor, sponsored }, index) => <PopularNearShopCard
              key={`${vendor.id}:${index}`}
              vendor={vendor}
              sponsored={sponsored}
            />)}
          </div>
        </section>}
        {items.length > 0 && <PopularNearCarousel items={items} onSeeAll={openSearch} />}
      </> : null;
    }
    if (sectionId === "featured_stores") {
      const cards = vendorCardsForSection("featured_stores", featuredStores, 6);
      return cards.length > 0 ? <section className="cm-section" aria-label="Featured stores">
      <div className="cm-section-heading"><h2>Featured stores</h2><span>Near you</span></div>
      <div className="cm-vendor-rail cm-vendor-rail--eats-featured">{cards.map(({ vendor, sponsored, adHref, onAdClick }, index) => <VendorCard key={`${vendor.id}:${index}`} vendor={vendor} sponsored={sponsored} featuredEats adHref={adHref} onAdClick={onAdClick} />)}</div>
    </section> : null;
    }
    if (sectionId === "current_offers") {
      return todayDealProducts.length > 0 ? <section className="cm-section" aria-label="Today's deals">
        <div className="cm-section-heading"><h2>Today&apos;s deals</h2><span>{Math.min(todayDealProducts.length, 10)} items</span></div>
        <div className="cm-today-deals-list">{todayDealProducts.slice(0, 10).map(({ product, vendor }) => <TodayDealCard key={product.id} product={product} vendor={vendor} />)}</div>
      </section> : null;
    }
    if (sectionId === "food_near_you") return sponsoredSectionContent(sectionId);
    if (sectionId === "kotas_near_you") {
      const products = productCardsForSection("kotas_near_you", kotaItems, 20);
      return products.length > 0 ? <section className="cm-section" aria-label="Kotas near you">
      <div className="cm-section-heading"><h2>Kotas near you</h2><span>{kotaItems.length} local favourites</span></div>
      <div className="cm-dish-rail cm-dish-rail--three-up">{products.map(({ product, vendor, sponsored, adHref, onAdClick }, index) => <ProductCard key={`${product.id}:${index}`} product={product} vendor={vendor} sponsored={sponsored} adHref={adHref} onAdClick={onAdClick} />)}</div>
    </section> : null;
    }
    if (sectionId === "from_local_menus") {
      const products = productCardsForSection("from_local_menus", dishes, 30);
      return products.length > 0 ? <section className="cm-section" aria-label="From local menus">
        <div className="cm-section-heading"><h2>From local menus</h2><span>{dishes.length} dishes</span></div>
        <div className="cm-dish-rail">{products.map(({ product, vendor, sponsored, adHref, onAdClick }, index) => <ProductCard key={`${product.id}:${index}`} product={product} vendor={vendor} sponsored={sponsored} adHref={adHref} onAdClick={onAdClick} />)}</div>
      </section> : null;
    }
    if (sectionId === "wings") {
      const products = productCardsForSection("wings", wingsItems, 10);
      return products.length > 0 ? <section className="cm-section" aria-label="Wings">
      <div className="cm-section-heading"><h2>Wings</h2><span>Flame-grilled favourites</span></div>
      <div className="cm-dish-rail">{products.map(({ product, vendor, sponsored, adHref, onAdClick }, index) => <ProductCard key={`${product.id}:${index}`} product={product} vendor={vendor} sponsored={sponsored} adHref={adHref} onAdClick={onAdClick} />)}</div>
    </section> : null;
    }
    if (sectionId === "sponsored_collection_anchor") {
      const products = sponsoredProductsAt("sponsored_collection_anchor").slice(0, 5);
      return products.length > 0 ? <section className="cm-section" aria-label="Sponsored collection">
        <div className="cm-section-heading"><h2>Weekend braai picks</h2><span>Sponsored collection</span></div>
        <div className="cm-dish-rail">{products.map(({ product, vendor, sponsored, adHref, onAdClick }, index) => <ProductCard key={`${product.id}:${index}`} product={product} vendor={vendor} sponsored={sponsored} adHref={adHref} onAdClick={onAdClick} />)}</div>
      </section> : null;
    }
    if (sectionId === "fresh_bakes") {
      const products = productCardsForSection("fresh_bakes", freshBakeItems, 10);
      return products.length > 0 ? <section className="cm-section" aria-label="Fresh bakes">
      <div className="cm-section-heading"><h2>Fresh bakes</h2><span>Fresh from local bakers</span></div>
      <div className="cm-dish-rail cm-dish-rail--three-up">{products.map(({ product, vendor, sponsored, adHref, onAdClick }, index) => <ProductCard key={`${product.id}:${index}`} product={product} vendor={vendor} sponsored={sponsored} adHref={adHref} onAdClick={onAdClick} />)}</div>
    </section> : null;
    }
    if (sectionId === "service_cards") return <section className="cm-section" aria-label="More services">
      <div className="cm-section-heading"><h2>More services</h2></div>
      <div className="cm-vendor-rail">
        <Link className="cm-service-tile cm-service-tile--chicks cm-service-tile--more-service" href="/browse?category=livestock&service=food">
          <span className="cm-service-copy"><strong>Live Stock</strong><small>Shop live chickens, goats, and sheep</small></span>
          <MarketCategoryIllustration name="Live chickens" className="cm-service-art cm-service-art--chicks" />
        </Link>
        <Link className="cm-service-tile cm-service-tile--parcel cm-service-tile--more-service" href="/parcels">
          <span className="cm-service-copy"><strong>Parcels</strong><small>Send or receive a local delivery</small></span>
          <Image src="/assets/loader/fetcha-runner-static-brand.svg" alt="" width={200} height={181} className="cm-service-art cm-service-art--parcel" />
        </Link>
      </div>
    </section>;
    if (sectionId === "gardens_local_market") {
      const products = productCardsForSection("gardens_local_market", gardenItems, 10);
      return products.length > 0 ? <section className="cm-section" aria-label="Markets">
      <div className="cm-section-heading"><h2>Markets</h2><span>Fresh produce and plants</span></div>
      <div className="cm-dish-rail">{products.map(({ product, vendor, sponsored, adHref, onAdClick }, index) => <ProductCard key={`${product.id}:${index}`} product={product} vendor={vendor} sponsored={sponsored} adHref={adHref} onAdClick={onAdClick} />)}</div>
    </section> : null;
    }
    if (sectionId === "all_stores") {
      if (visible.length === 0) return null;
      const cards = vendorCardsForSection("all_stores", visible, 10);
      return <section className="cm-section" aria-label="All stores">
      <div className="cm-section-heading"><h2>{query ? "Matching stores" : "All stores"}</h2><span>{visible.length} {visible.length === 1 ? "store" : "stores"}</span></div>
      {favoriteError && <p className="cm-all-store-favorite-error" role="alert">{favoriteError}</p>}
      <div className="cm-vendor-grid cm-vendor-grid--all-stores">{cards.map(({ vendor, sponsored, adHref, onAdClick }, index) => <VendorCard
        key={`${vendor.id}:${index}`}
        vendor={vendor}
        sponsored={sponsored}
        adHref={adHref}
        onAdClick={onAdClick}
        allStoresCard
        favorite={favoriteVendorIds.has(vendor.id)}
        favoriteLoading={!favoriteVendorIdsReady}
        favoriteSaving={favoriteSavingVendorIds.has(vendor.id)}
        onToggleFavorite={toggleVendorFavorite}
      />)}</div>
    </section>;
    }
    return null;
  }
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
    {!(catalogueMode && shopDepartmentSelected) && <CustomerHeader locationLabel={area} onOpenSearch={openSearch} scrolled={headerScrolled} />}
    <main className={`cm-page ${browseMode ? "cm-browse-content" : "cm-home-page"}${catalogueMode ? " cm-shop-catalogue-page" : ""}`}>
      {browseMode ? <>
        {!(catalogueMode && shopDepartmentSelected) && <>
        {catalogueMode && <div className="cm-browse-heading cm-shop-browse-title"><h1>Shop</h1></div>}
        <div className={catalogueMode ? "cm-shop-group-sticky" : undefined}>
        <div className={catalogueMode ? "cm-browse-heading cm-shop-browse-controls" : "cm-browse-heading"}>
          {!catalogueMode && <h1>{isBrowseScoped ? browseTitle : "Shop local stores"}</h1>}
          <div className="cm-shoplist-search-row">
            {catalogueMode ? <label className="cm-multi-search cm-catalogue-search">
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.5 4.5" /></svg>
              <input className="cm-catalogue-search-input" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search shop products…" />
            </label> : <button className="cm-multi-search" type="button" onClick={openSearch}>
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
        <nav className="cm-browse-service-nav" aria-label={catalogueMode ? "Shop product groups" : "Shop services"}>
          {catalogueMode
            ? SHOP_SERVICE_TABS.filter((tab) => ["all", "butchery", "markets", "motor-care", "electronics"].includes(tab.group)
              || !availableShopGroups || availableShopGroups.includes(tab.group))
              .sort((left, right) => GROUP_ORDER.indexOf(left.group) - GROUP_ORDER.indexOf(right.group))
              .map((tab) => <button
                key={tab.filter}
                type="button"
                className={catalogueCategory === tab.filter ? "is-active" : ""}
                onClick={() => {
                  setCatalogueCategory(tab.filter);
                  setActiveBrowseCategory("category" in tab ? tab.category : undefined);
                  setActiveBrowseService("category" in tab ? marketplaceServiceForCategory(tab.category)?.id : undefined);
                  setActiveBrowseDepartment(null);
                  setShopDepartmentSelected(false);
                  router.push(`/browse?g=${tab.group}`, { scroll: false });
                }}
              >
                <MarketCategoryIllustration name={tab.image} /><span>{tab.label}</span>
              </button>)
            : <Link href="/browse" className={!isBrowseScoped ? "is-active" : ""}>
              <MarketCategoryIllustration name="All" /><span>All</span>
            </Link>}
          {!catalogueMode && MARKETPLACE_SERVICES.map((service) => service.id === "parcel"
            ? <Link key={service.id} href="/parcels" className={browseService?.id === service.id ? "is-active" : ""}>
              <MarketCategoryIllustration name={service.image} /><span>{service.label}</span>
            </Link>
            : <Link
                key={service.id}
                href={`/browse?category=${service.categorySlug}&service=${service.id}`}
                className={browseService?.id === service.id ? "is-active" : ""}
              >
                <MarketCategoryIllustration name={service.image} /><span>{service.label}</span>
              </Link>)}
        </nav>
        </div>
        {!catalogueMode && browseCategoryOptions.length > 0 && browseDepartmentOptions.length === 0 && <section className="cm-quick-picks cm-browse-category-tabs-sticky" aria-label="Shop categories">
          <div className="cm-section-heading"><h2>{browseService ? `${browseService.label} categories` : "Shop by category"}</h2></div>
          <div className="cm-browse-subcategory-tabs">
            {browseCategoryOptions.map((category) => <button
              key={category.slug}
              type="button"
              className={`cm-browse-subcategory-tab${activeBrowseCategory === category.slug ? " is-active" : ""}`}
              aria-pressed={activeBrowseCategory === category.slug}
              onClick={() => selectBrowseCategory(category)}
            >
              <MarketCategoryIllustration name={category.name} />
              <span>{category.name}</span>
            </button>)}
          </div>
        </section>}
        {!catalogueMode && browseDepartmentOptions.length > 0 && <section className="cm-browse-hierarchy" aria-label="Shop departments">
          <div className={`cm-quick-picks-rail cm-browse-department-rail${selectedMasterDepartment ? " is-expanded" : ""}`}>
            {browseDepartmentOptions.map((department, departmentIndex) => {
              const isSelected = selectedMasterDepartment?.id === department.id;
              const pillStyle = browseDepartmentPillStyle(departmentIndex, browseDepartmentOptions.length);
              return <Fragment key={department.id}>
                <button
                  type="button"
                  style={pillStyle}
                  className={`cm-quick-pick cm-home-category-pill cm-browse-department-pill${isSelected ? " is-active" : selectedMasterDepartment ? " cm-browse-department-pill--leaving" : ""}`}
                  aria-pressed={isSelected}
                  aria-hidden={Boolean(selectedMasterDepartment && !isSelected)}
                  tabIndex={selectedMasterDepartment && !isSelected ? -1 : 0}
                  onClick={() => {
                    setActiveBrowseDepartment(isSelected ? null : department);
                    if (catalogueMode) setCatalogueCategory(isSelected ? "All items" : department.name);
                    const params = new URLSearchParams(window.location.search);
                    if (isSelected) params.delete("department");
                    else params.set("department", department.slug);
                    window.history.replaceState({}, "", `/browse?${params.toString()}`);
                    const results = document.getElementById("market-results");
                    if (results) window.scrollTo({ top: results.getBoundingClientRect().top + window.scrollY - 120, behavior: "smooth" });
                  }}
                >
                  <MarketCategoryIllustration name={department.name} className="cm-home-category-pill-image" />
                  <span title={department.name}>{shortBrowseLabel(department.name)}</span>
                </button>
                {isSelected && browseSubcategoryOptions.length > 0 && <div className="cm-browse-inline-subcategories" aria-label={`${department.name} subcategories`}>
                  {browseSubcategoryOptions.map((subcategory) => <button
                    key={subcategory.id}
                    type="button"
                    style={pillStyle}
                    className={`cm-home-category-pill cm-browse-inline-subcategory${activeBrowseDepartment?.id === subcategory.id ? " is-active" : ""}`}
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
                    <MarketCategoryIllustration name={subcategory.name} className="cm-home-category-pill-image" />
                    <span title={subcategory.name}>{shortBrowseLabel(subcategory.name)}</span>
                  </button>)}
                </div>}
              </Fragment>;
            })}
          </div>
          {browseSpiritOptions.length > 0 && <div className="cm-browse-hierarchy-level">
            <div className="cm-browse-subcategory-tabs">
              {browseSpiritOptions.map((spirit) => <button
                key={spirit.id}
                type="button"
                className={`cm-browse-subcategory-tab${activeBrowseDepartment?.id === spirit.id ? " is-active" : ""}`}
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
                <MarketCategoryIllustration name={spirit.name} />
                <span title={spirit.name}>{shortBrowseLabel(spirit.name)}</span>
              </button>)}
            </div>
          </div>}
        </section>}
        {catalogueMode && catalogueCategory === "All items" && <section className="cm-shoplist-cards" aria-label="Shop Lists">
          <Link href="/shop-lists/new?kind=shopping" className="cm-shoplist-card cm-shoplist-card--shopping">
            <span className="cm-shoplist-card-icon" aria-hidden="true">☷</span><strong>Shopping list</strong><span className="cm-shoplist-card-arrow" aria-hidden="true">›</span>
          </Link>
          <Link href="/shop-lists/new?kind=stokvel" className="cm-shoplist-card cm-shoplist-card--stokvel">
            <span className="cm-shoplist-card-icon" aria-hidden="true">◉</span><strong>Stokvel</strong><span className="cm-shoplist-card-arrow" aria-hidden="true">›</span>
          </Link>
          <Link href="/shop-lists/new?kind=errands" className="cm-shoplist-card cm-shoplist-card--errands">
            <span className="cm-shoplist-card-icon cm-shoplist-card-icon--runner" aria-hidden="true"><Image src="/assets/loader/fetcha-runner-static-brand.svg" alt="" width={24} height={22} /></span><strong>Errands</strong><span className="cm-shoplist-card-arrow" aria-hidden="true">›</span>
          </Link>
        </section>}
        </>}
      </> : <>
          <div className="cm-eats-greeting">
            <p className="cm-eats-greeting-label">{greeting}</p>
            <h1 className="cm-greeting">What are we eating today?</h1>
          </div>
        <button className="cm-multi-search" type="button" onClick={openSearch}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.5 4.5" /></svg>
          <span>Search food, drinks, groceries…</span>
        </button>
        <nav ref={serviceTilesRef} className="cm-quick-picks-rail cm-home-eats-menu" aria-label="Food categories">
          {quickPickCategories.map((category) => <button
            key={category.slug}
            type="button"
            className={`cm-quick-pick${selectedCategories.includes(category.name) ? " is-selected" : ""}`}
            aria-pressed={selectedCategories.includes(category.name)}
            onClick={() => toggleMenuCategory(category.name)}
          >
            <i aria-hidden="true"><MarketCategoryIllustration name={category.name} /></i>
            <span>{category.name}</span>
          </button>)}
        </nav>
        <div className={`cm-home-category-sticky${homeStickyVisible ? " is-visible" : ""}`}>
          <div className="cm-home-category-sticky-inner">
            <nav className="cm-home-category-sticky-rail" aria-label="Food categories">
              <button className="cm-home-category-search" type="button" aria-label="Search" onClick={openSearch}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.5 4.5" /></svg>
              </button>
              {quickPickCategories.map((category) => <button
                key={category.slug}
                type="button"
                aria-pressed={selectedCategories.includes(category.name)}
                className={`cm-home-category-pill cm-home-category-pill--food${selectedCategories.includes(category.name) ? " is-active" : ""}`}
                onClick={() => toggleMenuCategory(category.name)}
              >
                <MarketCategoryIllustration name={category.name} className="cm-home-category-pill-image" />
                <span>{category.name}</span>
              </button>)}
              <button className="cm-home-more-button" type="button" aria-label="More customer services" aria-expanded={moreOpen} onClick={() => setMoreOpen((open) => !open)}>+</button>
            </nav>
            {moreOpen && <div className="cm-home-more-sheet" role="menu" aria-label="More customer services">
              <Link href="/shop-lists" role="menuitem" onClick={() => setMoreOpen(false)}>Shop Lists</Link>
              <Link href="/shop-lists/new?kind=stokvel" role="menuitem" onClick={() => setMoreOpen(false)}>Stokvel list</Link>
              <Link href="/shop-lists/new?kind=errands" role="menuitem" onClick={() => setMoreOpen(false)}>Errands</Link>
            </div>}
          </div>
        </div>
      </>}

      {!catalogueMode && <div className="cm-filter-rail" role="group" aria-label="Filter shops">
        <button type="button" className={filter === "all" ? "is-active" : ""} aria-pressed={filter === "all"} onClick={() => { setFilter("all"); setSelectedCategories([]); }}>All local shops</button>
        <button type="button" className={filter === "offers" ? "is-active" : ""} aria-pressed={filter === "offers"} onClick={() => setFilter("offers")}>Today&apos;s deals</button>
      </div>}
      {catalogueMode
        ? <ShopCataloguePage
          selectedCategory={catalogueCategory}
          searchQuery={query}
          localMarketProductCards={localMarketBrowseItems.map(({ product, vendor }) => (
            <LocalMarketProductCard key={product.id} product={product} vendor={vendor} />
          ))}
          poultryProductCards={freshPoultryItems.map(({ product, vendor }) => (
            <LiveStockProductCard key={product.id} product={product} vendor={vendor} />
          ))}
          onDepartmentSelected={setShopDepartmentSelected}
          onAvailableGroups={setAvailableShopGroups}
          onBackToBrowse={() => {
            setCatalogueCategory("All items");
            setActiveBrowseCategory(undefined);
            setActiveBrowseService(undefined);
            setShopDepartmentSelected(false);
            router.push("/browse?g=all", { scroll: false });
          }}
        />
        : browseMode && browseService?.id === "local-markets" ? <div id="market-results">
          {loading ? <Loader size={88} label="Loading fresh market listings…" className="fm-loader--block" /> : loadError ? <section className="cm-empty-state" role="alert">
            <h2>Fresh from local markets couldn’t load</h2><p>{loadError}</p><button type="button" className="cm-button cm-button--small" onClick={() => { setLoading(true); setReloadCount((count) => count + 1); }}>Try again</button>
          </section> : <>
            <FreshPoultrySection items={freshPoultryItems} />
            <LocalMarketBrowseSection items={localMarketBrowseItems} loading={false} />
          </>}
        </div>
        : <div id="market-results">
        {loading ? <Loader size={88} label="Loading local shops…" className="fm-loader--block" /> : loadError ? <section className="cm-empty-state" role="alert">
          <h2>Shops couldn’t load</h2><p>{loadError}</p><button type="button" className="cm-button cm-button--small" onClick={() => { setLoading(true); setReloadCount((count) => count + 1); }}>Try again</button>
        </section> : !browseMode && selectedCategories.length > 0 ? <>
          {homeSectionDisplayOrder.map((sectionId) => <Fragment key={sectionId}>
            {placementsAt(sectionId, "inside")}
            {sectionId === "hero" && homeSectionContent(sectionId)}
            {sectionId !== "hero" && sectionId !== "all_stores" && sponsoredSectionContent(sectionId)}
            {placementsAt(sectionId, "after")}
          </Fragment>)}
          <div className="cm-filter-rail cm-category-store-filters" role="group" aria-label="Filter matching stores">
            <button type="button" className={categoryOffersActive ? "is-active" : ""} aria-pressed={categoryOffersActive} onClick={() => {
              if (filter === "offers") {
                setFilter("all");
                setCategoryStoreFilters((current) => {
                  const next = new Set(current);
                  next.delete("offers");
                  return next;
                });
              } else {
                toggleCategoryStoreFilter("offers");
              }
            }}>Offers</button>
            <button type="button" className={categoryStoreFilters.has("under30") ? "is-active" : ""} aria-pressed={categoryStoreFilters.has("under30")} onClick={() => toggleCategoryStoreFilter("under30")}>Under 30 min</button>
            <button type="button" className={categoryStoreFilters.has("topRated") ? "is-active" : ""} aria-pressed={categoryStoreFilters.has("topRated")} onClick={() => toggleCategoryStoreFilter("topRated")}>Top rated</button>
          </div>
          <section className="cm-section cm-category-store-results" aria-label={`Stores matching ${selectedCategories.join(", ")}`}>
            <div className="cm-section-heading">
              <h2>{selectedCategories.join(" · ")}</h2>
              <span>{categoryStoreCards.length} {categoryStoreCards.length === 1 ? "store" : "stores"}</span>
            </div>
            {favoriteError && <p className="cm-all-store-favorite-error" role="alert">{favoriteError}</p>}
            {categoryStoreCards.length > 0 ? <div className="cm-vendor-grid cm-vendor-grid--all-stores cm-category-store-list">
              {categoryStoreCards.map(({ vendor, sponsored, adHref, onAdClick }, index) => <VendorCard
                key={`${vendor.id}:${index}`}
                vendor={vendor}
                sponsored={sponsored}
                adHref={adHref}
                onAdClick={onAdClick}
                allStoresCard
                favorite={favoriteVendorIds.has(vendor.id)}
                favoriteLoading={!favoriteVendorIdsReady}
                favoriteSaving={favoriteSavingVendorIds.has(vendor.id)}
                onToggleFavorite={toggleVendorFavorite}
              />)}
            </div> : <section className="cm-empty-state">
              <span className="cm-empty-icon"><CategoryIcon name="Hot Plates" className="h-8 w-8" /></span>
              <h2>No matching stores</h2>
              <p>Try changing the filters or choose another food category.</p>
            </section>}
          </section>
        </> : !browseMode && filter === "offers" ? todayDealProducts.length > 0 ? <section className="cm-section" aria-label="Today's deals">
          <div className="cm-section-heading"><h2>Today&apos;s deals</h2><span>{todayDealProducts.length} items</span></div>
          <div className="cm-today-deals-list">{todayDealProducts.map(({ product, vendor }) => <TodayDealCard key={product.id} product={product} vendor={vendor} />)}</div>
        </section> : <section className="cm-empty-state">
          <span className="cm-empty-icon"><CategoryIcon name="Hot Plates" className="h-8 w-8" /></span>
          <h2>No deals today</h2>
          <p>Items included in active offers will appear here when available.</p>
          <button type="button" className="cm-button cm-button--small" onClick={() => setFilter("all")}>Show all shops</button>
        </section> : !browseMode ? <>
          {homeSectionDisplayOrder.map((sectionId) => <Fragment key={sectionId}>
            {placementsAt(sectionId, "inside")}
            {homeSectionContent(sectionId)}
            {placementsAt(sectionId, "after")}
          </Fragment>)}
          {!visible.length && <section className="cm-empty-state">
            <span className="cm-empty-icon"><CategoryIcon name="Hot Plates" className="h-8 w-8" /></span>
            <h2>{selectedCategories.length ? `No ${selectedCategories.join(" or ")} menu items found` : "No shops here yet. We’ll let you know when they open."}</h2>
            <p>{selectedCategories.length ? "Try a different menu category or clear the filters to see all items." : "Approved local food and garden shops will appear here as businesses join."}</p>
            {selectedCategories.length > 0 && <button type="button" className="cm-button cm-button--small" onClick={() => setSelectedCategories([])}>Show all menu items</button>}
          </section>}
        </> : visible.length ? <>
          {popularItems.length > 0 && <PopularNearCarousel items={popularItems} onSeeAll={openSearch} />}
          {featuredStores.length > 0 && <section className="cm-section">
            <div className="cm-section-heading"><h2>Featured stores</h2><span>Near you</span></div>
            <div className="cm-vendor-rail cm-vendor-rail--eats-featured">{featuredStores.map((vendor) => <VendorCard key={vendor.id} vendor={vendor} featuredEats />)}</div>
          </section>}
          <FreshPoultrySection items={freshPoultryItems} />
          {serviceSections.filter(({ service }) => service.id !== "chicks").map(({ service, vendors: sectionVendors, items }) => <section key={service.id} className="cm-section">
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
            <div className="cm-dish-rail cm-dish-rail--three-up">{freshBakeItems.map(({ product, vendor }) => <ProductCard key={product.id} product={product} vendor={vendor} />)}</div>
          </section>}
          {gardenItems.length > 0 && <section className="cm-section">
            <div className="cm-section-heading"><h2>Markets</h2><span>Fresh produce & plants</span></div>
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
      catalogueMode={catalogueMode}
      localMarketMode={browseService?.id === "local-markets"}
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
