"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { zar } from "@/lib/money";
import { CustomerHeader } from "./customer-header";
import { PromotionBanners, type MarketPromotion } from "./promotion-banners";
import { PromotionTag } from "./promotion-tag";
import { CategoryIcon } from "@/components/category-icon";
import { useCart } from "./cart-store";
import { cachedFetch, peekCachedJson } from "@/lib/client-read-cache";

type Product = {
  id: string;
  name: string;
  price_cents: number;
  is_available: boolean;
  image: string | null;
  promotionLabel: string | null;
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
  promotionLabel: string | null;
  category: { name: string } | null;
  products: Product[];
};

type Category = { slug: string; name: string };
type MarketFilter = "all" | "offers";
const MARKET_CACHE_POLICY = { maxAgeMs: 60_000, staleWhileRevalidateMs: 120_000 };

const categoryLabel = (name: string) => ({
  "Hot Plates": "Plates",
  "Fresh Bakes": "Bakes",
  "Garden Fresh": "Garden",
}[name] ?? name);

function ProductCard({ product, vendor }: { product: Product; vendor: Vendor }) {
  const cart = useCart();
  return     <button type="button" className="cm-dish-card" onClick={() => cart.openOptions(product.id)} disabled={!vendor.is_open || !product.is_available}>
    <div className="cm-dish-image">
      {product.image
        ? <Image src={product.image} alt="" fill sizes="(max-width: 639px) 42vw, (max-width: 1023px) 25vw, 220px" unoptimized />
        : <CategoryIcon name={vendor.category?.name} className="h-10 w-10" />}
      {product.promotionLabel && <PromotionTag label={product.promotionLabel} />}
    </div>
    <strong>{product.name}</strong>
    <span className="cm-dish-meta"><b>{zar(product.price_cents)}</b> · {vendor.business_name}</span>
    <span className="cm-dish-location">{!product.is_available ? "Currently unavailable" : !vendor.is_open ? "Shop closed" : vendor.public_area_label ?? "Lebowakgomo"}</span>
  </button>;
}

export function MarketHome() {
  const cachedMarket = peekCachedJson<{ vendors?: Vendor[]; categories?: Category[]; promotions?: MarketPromotion[] }>("/api/market", MARKET_CACHE_POLICY);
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
        const body = await result.json() as { vendors: Vendor[]; categories?: Category[]; area?: string; promotions?: MarketPromotion[] };
        if (active) {
          setLoadError("");
          setVendors(body.vendors);
          setCategories(body.categories ?? []);
          setPromotions(body.promotions ?? []);
          setArea(savedLabel ?? body.area ?? (lat !== undefined && lng !== undefined ? "Near you" : "Lebowakgomo"));
        }
      } catch (reason) {
        if (active) {
          setVendors([]);
          setPromotions([]);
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
    const matchesCategory = category === "All" || vendor.category?.name === category;
    const matchesOffer = filter === "all" || Boolean(vendor.promotionLabel);
    const text = `${vendor.business_name} ${vendor.description ?? ""} ${vendor.products.map((item) => item.name).join(" ")} ${vendor.promotionLabel ?? ""}`.toLowerCase();
    return matchesCategory && matchesOffer && text.includes(query.trim().toLowerCase());
  }), [category, filter, query, vendors]);

  const dishes = useMemo(() => visible.flatMap((vendor) => vendor.products.map((product) => ({ product, vendor }))), [visible]);

  return <div className="customer-app cm-home">
    <CustomerHeader locationLabel={area} />
    <main className="cm-page cm-home-page">
      <section className="cm-hero">
        <div>
          <h1>Good food, made <span>close to home.</span></h1>
        </div>
        <label className="cm-search">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></svg>
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search dishes or local shops" aria-label="Search dishes or local shops" />
          {query && <button type="button" aria-label="Clear search" onClick={() => setQuery("")}>×</button>}
        </label>
      </section>

      <nav className="cm-categories" aria-label="Food categories">
        {[{ slug: "All", name: "All" }, ...categories].map((item) => (
          <button key={item.slug} type="button" className={`cm-category ${category === item.name ? "is-active" : ""}`} aria-pressed={category === item.name} onClick={() => setCategory(item.name)}>
            <span className="cm-category-icon"><CategoryIcon name={item.name} /></span><span>{categoryLabel(item.name)}</span>
          </button>
        ))}
      </nav>

      <PromotionBanners promotions={promotions} />

      <div className="cm-filter-rail" role="group" aria-label="Filter shops">
        <button type="button" className={filter === "all" ? "is-active" : ""} aria-pressed={filter === "all"} onClick={() => setFilter("all")}>All local shops</button>
        <button type="button" className={filter === "offers" ? "is-active" : ""} aria-pressed={filter === "offers"} onClick={() => setFilter("offers")}>Current offers</button>
      </div>

      <div id="market-results">
        {loading ? <div className="cm-vendor-grid">{[1, 2, 3].map((item) => <div key={item} className="cm-loading-card" />)}</div> : loadError ? <section className="cm-empty-state" role="alert">
          <h2>Shops couldn’t load</h2><p>{loadError}</p><button type="button" className="cm-button cm-button--small" onClick={() => { setLoading(true); setReloadCount((count) => count + 1); }}>Try again</button>
        </section> : visible.length ? <>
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
  </div>;
}
