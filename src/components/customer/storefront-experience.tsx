"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { CategoryIcon } from "@/components/category-icon";
import { CustomerHeader } from "@/components/customer/customer-header";
import { HighVolumeNotice } from "@/components/customer/high-volume-notice";
import { ensureCustomerSession } from "@/lib/customer-session";
import { shopCoverPlaceholder, SHOP_LOGO_PLACEHOLDER } from "@/lib/shop-image-placeholders";
import { zar } from "@/lib/money";
import { displayProductName } from "@/lib/product-display";
import { useCart } from "./cart-store";
import { ProductList, type MenuProduct } from "./product-list";
import { ShopFallbackImage } from "./shop-fallback-image";

type Props = {
  vendor: {
    id: string;
    slug: string;
    name: string;
    description: string | null;
    area: string | null;
    logo: string | null;
    cover: string | null;
    category: string | null;
    isOpen: boolean;
    isCheckedIn: boolean;
    prepMinutes: number | null;
    minimumOrderCents: number;
    minimumDeliveryFeeCents: number | null;
    acceptsDelivery: boolean;
    acceptsCollection: boolean;
    isDemo: boolean;
    ordersPaused: boolean;
    highVolume: boolean;
    capacityReached: boolean;
  };
  products: MenuProduct[];
  reviewStats: {
    averageRating: number;
    reviewCount: number;
  };
};

function SearchIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.5 4.5" /></svg>;
}

function HeartIcon({ filled = false }: { filled?: boolean }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true" className={filled ? "is-filled" : ""}><path d="M20.8 8.7c0 5.2-8.8 11-8.8 11S3.2 13.9 3.2 8.7A4.7 4.7 0 0 1 12 6.2a4.7 4.7 0 0 1 8.8 2.5Z" /></svg>;
}

function ShareIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="18" cy="5" r="2.5" /><circle cx="6" cy="12" r="2.5" /><circle cx="18" cy="19" r="2.5" /><path d="m8.2 10.8 7.6-4.5M8.2 13.2l7.6 4.5" /></svg>;
}

function BackIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>;
}

function LocationIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21Z" /><circle cx="12" cy="9.5" r="2.5" /></svg>;
}

export function StorefrontExperience({ vendor, products, reviewStats }: Props) {
  const router = useRouter();
  const cart = useCart();
  const [compact, setCompact] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [favorite, setFavorite] = useState(false);
  const [favoriteLoading, setFavoriteLoading] = useState(true);
  const [favoriteSaving, setFavoriteSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const searchInput = useRef<HTMLInputElement>(null);
  const noticeTimer = useRef<number | null>(null);
  const compactRef = useRef(false);

  const searchResults = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return products
      .filter((product) => !query || [
        product.name,
        product.description ?? "",
        product.menu_category,
      ].some((value) => value.toLowerCase().includes(query)))
      .sort((a, b) => b.order_count - a.order_count || a.name.localeCompare(b.name))
      .slice(0, 30);
  }, [products, searchTerm]);
  const dealProducts = useMemo(() => products.filter((product) => product.promotionLabel), [products]);

  useEffect(() => {
    let frame = 0;
    const mobileViewport = window.matchMedia("(max-width: 1023px)");
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updateCompact = () => {
      const cover = document.querySelector<HTMLElement>(".cm-store-cover");
      if (!cover) return;
      const progressRange = Math.max(1, cover.offsetHeight - 70);
      const progress = mobileViewport.matches && !reducedMotion.matches
        ? Math.min(1, Math.max(0, window.scrollY / progressRange))
        : 0;
      cover.style.setProperty("--cm-cover-shift", `${(-22 * progress).toFixed(1)}px`);
      cover.style.setProperty("--cm-cover-scale", (1 + 0.12 * progress).toFixed(3));
      cover.style.setProperty("--cm-cover-brightness", (1 - 0.18 * progress).toFixed(3));
      cover.style.setProperty("--cm-cover-scrim", (0.42 * progress).toFixed(3));
      cover.style.setProperty("--cm-cover-copy-opacity", (1 - progress).toFixed(3));
      cover.style.setProperty("--cm-cover-copy-shift", `${(-18 * progress).toFixed(1)}px`);
      const threshold = Math.max(0, cover.offsetHeight - 90);
      const next = window.scrollY > threshold - (compactRef.current ? 18 : 0);
      if (next === compactRef.current) return;
      compactRef.current = next;
      setCompact(next);
    };
    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        updateCompact();
      });
    };
    updateCompact();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void ensureCustomerSession()
      .then(async () => {
        if (controller.signal.aborted) return null;
        const response = await fetch(`/api/customer/favorites/${vendor.id}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Could not load this shop's saved status.");
        return response.json() as Promise<{ isFavorite: boolean }>;
      })
      .then((result) => {
        if (result && !controller.signal.aborted) setFavorite(result.isFavorite);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        console.error("Could not load the saved shop status.", error);
      })
      .finally(() => {
        if (!controller.signal.aborted) setFavoriteLoading(false);
      });
    return () => controller.abort();
  }, [vendor.id]);

  useEffect(() => {
    if (!searchOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusTimer = window.setTimeout(() => searchInput.current?.focus(), 30);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSearchOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [searchOpen]);

  useEffect(() => () => {
    if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
  }, []);

  function showNotice(message: string) {
    setNotice(message);
    if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(""), 3200);
  }

  async function toggleFavorite() {
    if (favoriteLoading || favoriteSaving) return;
    setFavoriteSaving(true);
    try {
      await ensureCustomerSession();
      const response = await fetch(`/api/customer/favorites/${vendor.id}`, {
        method: favorite ? "DELETE" : "POST",
      });
      if (!response.ok) throw new Error("Could not update this saved shop.");
      setFavorite(!favorite);
      showNotice(favorite ? "Removed from saved shops." : "Shop saved to your favourites.");
    } catch (error) {
      console.error("Could not update the saved shop status.", error);
      showNotice("Couldn't update favourites. Please try again.");
    } finally {
      setFavoriteSaving(false);
    }
  }

  async function shareStore() {
    const url = new URL(`/v/${vendor.slug}`, window.location.origin).toString();
    try {
      if (navigator.share) {
        await navigator.share({ title: vendor.name, url });
        return;
      }
      if (!navigator.clipboard) throw new Error("Sharing is not available in this browser.");
      await navigator.clipboard.writeText(url);
      showNotice("Shop link copied.");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      console.error("Could not share the shop link.", error);
      showNotice("Couldn't share this shop. Please try again.");
    }
  }

  function openSearch() {
    setSearchTerm("");
    setSearchOpen(true);
  }

  function openSearchResult(productId: string) {
    setSearchOpen(false);
    router.push(`/v/${vendor.slug}/i/${productId}`);
  }

  const prepLabel = vendor.prepMinutes
    ? `${Math.max(0, vendor.prepMinutes - 5)} - ${vendor.prepMinutes + 5} min prep`
    : "Ready now";
  const fulfilmentLabel = [
    vendor.acceptsDelivery ? "Delivery" : null,
    vendor.acceptsCollection ? "Collection" : null,
  ].filter(Boolean).join(" · ") || "Unavailable";

  return <div className="customer-app cm-store">
    <CustomerHeader locationLabel={vendor.area ?? undefined} onOpenSearch={openSearch} />
    <main className="cm-page cm-store-page">
      <div className={`cm-store-compact ${compact ? "is-visible" : ""}`} aria-hidden={!compact}>
        <Link href="/order" className="cm-store-compact-back" aria-label="Back to shops"><BackIcon /></Link>
        <div className="cm-store-compact-copy">
          <strong>{vendor.name}</strong>
          <span>{prepLabel} <i aria-hidden="true">·</i> {vendor.area ?? "Local shop"}</span>
        </div>
        <button
          type="button"
          className="cm-store-icon-button"
          aria-label={favorite ? "Remove shop from favourites" : "Add shop to favourites"}
          aria-pressed={favorite}
          disabled={favoriteLoading || favoriteSaving}
          onClick={() => void toggleFavorite()}
        ><HeartIcon filled={favorite} /></button>
        <button type="button" className="cm-store-icon-button" aria-label="Search this menu" onClick={openSearch}><SearchIcon /></button>
        <button type="button" className="cm-store-icon-button" aria-label="Share this shop" onClick={() => void shareStore()}><ShareIcon /></button>
      </div>

      <section className="cm-store-cover" aria-label={`${vendor.name} cover`}>
        <div className="cm-store-cover-media">
          <ShopFallbackImage src={vendor.cover} fallbackSrc={shopCoverPlaceholder(vendor.id)} alt="" fill sizes="(min-width: 1024px) 1280px, 100vw" unoptimized priority />
          <div className="cm-store-cover-shade" />
        </div>
        <div className="cm-store-cover-actions">
          <Link className="cm-store-icon-button" href="/order" aria-label="Back to shops"><BackIcon /></Link>
          <div>
            <button type="button" className="cm-store-icon-button" aria-label="Search this menu" onClick={openSearch}><SearchIcon /></button>
            <button type="button" className="cm-store-icon-button" aria-label="Share this shop" onClick={() => void shareStore()}><ShareIcon /></button>
            <button
              type="button"
              className="cm-store-icon-button"
              aria-label={favorite ? "Remove shop from favourites" : "Add shop to favourites"}
              aria-pressed={favorite}
              disabled={favoriteLoading || favoriteSaving}
              onClick={() => void toggleFavorite()}
            ><HeartIcon filled={favorite} /></button>
          </div>
        </div>
        <div className="cm-store-cover-copy">
          <ShopFallbackImage src={vendor.logo} fallbackSrc={SHOP_LOGO_PLACEHOLDER} alt="" width={76} height={76} unoptimized className="cm-store-cover-logo" />
          <div className="cm-store-cover-copy-text">
            <h1>{vendor.name}</h1>
            <span className="cm-store-cover-rating">★ {reviewStats.reviewCount ? reviewStats.averageRating.toFixed(1) : "New"} · {reviewStats.reviewCount} {reviewStats.reviewCount === 1 ? "review" : "reviews"}</span>
          </div>
        </div>
      </section>

      <section className="cm-store-info">
        <div className="cm-store-heading">
          <ShopFallbackImage src={vendor.logo} fallbackSrc={SHOP_LOGO_PLACEHOLDER} alt="" width={76} height={76} unoptimized className="cm-store-logo" />
          <p className="cm-eyebrow">{vendor.category ?? "Local shop"}</p>
          <h1>{vendor.name}</h1>
          <p className="cm-store-description">{vendor.description || "Locally made, ready to order."}</p>
          {vendor.area && <p className="cm-store-location"><LocationIcon />{vendor.area}</p>}
          <div className="cm-store-heading-actions">
            <Link className="cm-store-rating" href={`/v/${vendor.slug}/reviews`}>
              <strong>★ {reviewStats.reviewCount ? reviewStats.averageRating.toFixed(1) : "New"}</strong>
              <span>{reviewStats.reviewCount} {reviewStats.reviewCount === 1 ? "review" : "reviews"}</span>
              <span aria-hidden="true">›</span>
            </Link>
            <span className={`cm-store-open ${vendor.isOpen ? "is-open" : "is-closed"}`}>
              <i aria-hidden="true" />{vendor.isOpen ? "Open now" : vendor.isCheckedIn ? "Closed now" : "Not checked in"}
            </span>
            <span className="cm-store-methods">{fulfilmentLabel}</span>
          </div>
          {vendor.highVolume && <p className="cm-store-volume"><HighVolumeNotice detail /></p>}
          {vendor.ordersPaused && <p className="cm-store-volume">This shop has temporarily paused new orders.</p>}
          {vendor.capacityReached && <p className="cm-store-volume">This shop has reached its current order limit and will accept orders again as capacity becomes available.</p>}
          {vendor.isDemo && <p className="cm-demo-note">Sample shop · sample menu and location</p>}
        </div>

        <div className="cm-store-stats">
          <div>
            <i className="cm-store-stat-blob" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="8.5" /><path d="M12 7v5l3 2" />
              </svg>
            </i>
            <b>{prepLabel}</b><span>Delivery time</span>
          </div>
          <div>
            <i className="cm-store-stat-blob" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="6" cy="17" r="3" /><circle cx="18" cy="17" r="3" />
                <path d="m6 17 4-7h4l4 7m-8-7 3 7m-2-4h5m-6-8h3" />
              </svg>
            </i>
            <b>{vendor.acceptsDelivery
              ? vendor.minimumDeliveryFeeCents === null
                ? "At checkout"
                : vendor.minimumDeliveryFeeCents === 0
                  ? "From free"
                  : `From ${zar(vendor.minimumDeliveryFeeCents)}`
              : "Not offered"}</b>
            <span>Delivery fee</span>
          </div>
          <div>
            <i className="cm-store-stat-blob" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M5 8h14l-1 12H6L5 8Z" /><path d="M9 9V6a3 3 0 0 1 6 0v3" />
              </svg>
            </i>
            <b>{vendor.minimumOrderCents > 0 ? zar(vendor.minimumOrderCents) : "No minimum"}</b>
            <span>Minimum order</span>
          </div>
        </div>

        {dealProducts.length > 0 && <section className="cm-store-deals" aria-labelledby="cm-store-deals-title">
          <h2 id="cm-store-deals-title" className="cm-store-deals-title">Today&apos;s deals</h2>
          <div className="cm-store-deals-list">
            {dealProducts.map((product) => {
              const productName = displayProductName(product.name);
              const unavailable = !vendor.isOpen
                || !product.is_available
                || (product.track_stock && (product.stock_count ?? 0) <= 0)
                || (!product.available_for_delivery && !product.available_for_collection);
              return <article className="cm-store-deal-card" key={product.id}>
                <span className={`cm-store-deal-image${product.image ? "" : " is-empty"}`}>
                  {product.image
                    ? <Image src={product.image} alt="" fill sizes="68px" unoptimized loading="lazy" decoding="async" />
                    : <CategoryIcon name={product.menu_category || vendor.category} className="h-8 w-8" />}
                </span>
                <div className="cm-store-deal-copy">
                  <span className="cm-store-deal-tag">{product.promotionLabel}</span>
                  <strong title={productName}>{productName}</strong>
                  <span className="cm-store-deal-price">{zar(product.price_cents)}</span>
                </div>
                <button
                  type="button"
                  className="cm-store-deal-add"
                  aria-label={`Choose options for ${productName}`}
                  disabled={unavailable}
                  onClick={() => cart.openOptions(product.id)}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
                </button>
              </article>;
            })}
          </div>
        </section>}
      </section>

      <ProductList products={products} isOpen={vendor.isOpen} highVolume={vendor.highVolume} vendorSlug={vendor.slug} />
    </main>

    {notice && <div className="cm-store-notice" role="status" aria-live="polite">{notice}</div>}

    {searchOpen && <div className="cm-store-search-overlay" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) setSearchOpen(false);
    }}>
      <section className="cm-store-search-panel" role="dialog" aria-modal="true" aria-label={`Search ${vendor.name} menu`}>
        <div className="cm-store-search-heading">
          <label className="cm-store-search-field">
            <SearchIcon />
            <input ref={searchInput} type="search" value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} placeholder="Search this menu" autoComplete="off" />
          </label>
          <button type="button" className="cm-store-search-cancel" onClick={() => setSearchOpen(false)}>Cancel</button>
        </div>
        <div className="cm-store-search-results">
          <h2>{searchTerm.trim() ? "Menu results" : "Explore the menu"}</h2>
          {searchResults.length ? searchResults.map((product) => <button key={product.id} type="button" className="cm-store-search-result" onClick={() => openSearchResult(product.id)}>
            <span className="cm-store-search-result-image">
              {product.image && <Image src={product.image} alt="" fill sizes="64px" unoptimized />}
            </span>
            <span className="cm-store-search-result-copy"><strong>{displayProductName(product.name)}</strong><small>{product.menu_category}</small></span>
            <strong className="cm-store-search-result-price">{zar(product.price_cents)}</strong>
          </button>) : <p className="cm-empty-inline">No menu items match “{searchTerm.trim()}”. Try another search.</p>}
        </div>
      </section>
    </div>}
  </div>;
}
