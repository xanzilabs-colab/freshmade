"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Loader } from "@/components/ui/loader";
import { CustomerHeader } from "./customer-header";
import { ensureCustomerSession } from "@/lib/customer-session";
import { shopCoverPlaceholder } from "@/lib/shop-image-placeholders";
import { zar } from "@/lib/money";
import { displayProductName } from "@/lib/product-display";
import { AccountBack, Icon } from "./account-ui";
import { ShopFallbackImage } from "./shop-fallback-image";

type FavoriteVendor = {
  id: string;
  slug: string;
  business_name: string;
  public_area_label: string | null;
  logo: string | null;
  cover: string | null;
  is_open: boolean;
  is_checked_in: boolean;
  accepts_delivery: boolean;
  accepts_collection: boolean;
  category: { name: string } | null;
};

type FavoriteLoadResult = { vendorIds?: string[]; error?: string };
type MarketResult = { vendors?: FavoriteVendor[]; error?: string };
type FavoriteProduct = {
  id: string;
  name: string;
  menuCategory: string;
  priceCents: number;
  image: string | null;
  vendorSlug: string;
  vendorName: string;
};
type FavoriteProductsResult = { products?: FavoriteProduct[]; error?: string };

export function CustomerFavourites() {
  const [vendors, setVendors] = useState<FavoriteVendor[] | null>(null);
  const [products, setProducts] = useState<FavoriteProduct[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [message, setMessage] = useState("");
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [reloadCount, setReloadCount] = useState(0);

  useEffect(() => {
    let active = true;
    async function loadFavourites() {
      setLoading(true);
      setError("");
      try {
        await ensureCustomerSession();
        const [favouritesResponse, productsResponse] = await Promise.all([
          fetch("/api/customer/favorites", { cache: "no-store" }),
          fetch("/api/customer/product-favorites", { cache: "no-store" }),
        ]);
        const [favourites, favoriteProducts] = await Promise.all([
          favouritesResponse.json() as Promise<FavoriteLoadResult>,
          productsResponse.json() as Promise<FavoriteProductsResult>,
        ]);
        if (!favouritesResponse.ok) throw new Error(favourites.error ?? "Could not load your favourites.");
        if (!productsResponse.ok) throw new Error(favoriteProducts.error ?? "Could not load saved items.");
        if (active) setProducts(favoriteProducts.products ?? []);
        const vendorIds = favourites.vendorIds ?? [];
        if (!vendorIds.length) {
          if (active) setVendors([]);
          return;
        }

        const marketResponse = await fetch("/api/market", { cache: "no-store" });
        const market = await marketResponse.json() as MarketResult;
        if (!marketResponse.ok) throw new Error(market.error ?? "Could not load saved shops.");
        const vendorsById = new Map((market.vendors ?? []).map((vendor) => [vendor.id, vendor]));
        if (active) setVendors(vendorIds.map((id) => vendorsById.get(id)).filter((vendor): vendor is FavoriteVendor => Boolean(vendor)));
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : "Could not load your favourites.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadFavourites();
    return () => { active = false; };
  }, [reloadCount]);

  async function removeFavourite(vendorId: string) {
    if (removingId) return;
    setRemovingId(vendorId);
    setActionError("");
    setMessage("");
    try {
      const response = await fetch(`/api/customer/favorites/${vendorId}`, { method: "DELETE" });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not remove this shop.");
      setVendors((current) => (current ?? []).filter((vendor) => vendor.id !== vendorId));
      setMessage("Shop removed from your favourites.");
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : "Could not remove this shop.");
    } finally {
      setRemovingId(null);
    }
  }

  async function removeFavoriteProduct(productId: string) {
    if (removingId) return;
    setRemovingId(productId);
    setActionError("");
    setMessage("");
    try {
      const response = await fetch(`/api/customer/product-favorites/${productId}`, { method: "DELETE" });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not remove this item.");
      setProducts((current) => (current ?? []).filter((product) => product.id !== productId));
      setMessage("Item removed from your favourites.");
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : "Could not remove this item.");
    } finally {
      setRemovingId(null);
    }
  }

  const count = (vendors?.length ?? 0) + (products?.length ?? 0);

  return <div className="customer-app ar">
    <CustomerHeader />
    <main className="ar-page">
      <AccountBack />
      <div className="ar-favhead"><h1>Favourites</h1>{vendors && <span className="ar-pill">{count}</span>}</div>
      <p className="ar-sub">All the local places you love, together in one place.</p>

      {message && <p className="ar-msg ok" role="status">{message}</p>}
      {actionError && <p className="ar-msg err" role="alert">{actionError}</p>}
      {error && <div className="ar-empty" role="alert">
        <b>Couldn’t load your favourites</b>{error}
        <button type="button" className="ar-btn sm" onClick={() => setReloadCount((current) => current + 1)}>Try again</button>
      </div>}

      {loading && !vendors && <Loader size={88} label="Loading favourites…" className="fm-loader--block" />}

      {!loading && !error && vendors?.length === 0 && products?.length === 0 && <div className="ar-empty">
        <div className="ar-ic"><Icon name="heart" size={24} /></div>
        <b>Your next favourite is out there</b>Tap the heart on a shop or item to save it here for later.
        <Link className="ar-btn" href="/order">Explore local shops</Link>
      </div>}

      {!error && Boolean(vendors?.length) && <div className="ar-favgrid">
        {vendors?.map((vendor) => <article className="ar-fav" key={vendor.id}>
          <Link className="ar-fav-link" href={`/v/${vendor.slug}`}>
            <div className="ar-cover">
              <ShopFallbackImage src={vendor.cover} fallbackSrc={shopCoverPlaceholder(vendor.id)} alt="" fill sizes="(max-width: 719px) 100vw, 360px" unoptimized />
              <span className="ar-pill">{vendor.is_open ? "Open now" : vendor.is_checked_in ? "Closed now" : "Not checked in"}</span>
            </div>
            <div className="ar-fav-body">
              <b>{vendor.business_name}</b>
              <p>{vendor.category?.name ?? "Local shop"} · {vendor.public_area_label ?? "Lebowakgomo"}</p>
              <div className="ar-pills">
                {vendor.accepts_delivery && <span className="ar-pill n">Delivery</span>}
                {vendor.accepts_collection && <span className="ar-pill n">Collection</span>}
              </div>
            </div>
          </Link>
          <button type="button" className="ar-heart" aria-label={`Remove ${vendor.business_name} from favourites`} aria-pressed="true" disabled={removingId === vendor.id} onClick={() => void removeFavourite(vendor.id)}>
            <Icon name="heart" size={20} />
          </button>
        </article>)}
      </div>}

      {!error && Boolean(products?.length) && <>
        <h2>Saved items</h2>
        <div className="ar-pgrid">
          {products?.map((product) => {
            const productName = displayProductName(product.name);
            return <article className="ar-prod" key={product.id}>
            <Link href={`/v/${product.vendorSlug}/i/${product.id}`}>
              <div className="ar-prod-img">{product.image && <Image src={product.image} alt="" fill sizes="160px" unoptimized />}</div>
              <div className="ar-prod-t">
                <strong>{productName}</strong>
                <span>{product.menuCategory} · {product.vendorName}</span>
                <b>{zar(product.priceCents)}</b>
              </div>
            </Link>
            <button type="button" className="ar-prod-x" aria-label={`Remove ${productName} from favourites`} disabled={removingId === product.id} onClick={() => void removeFavoriteProduct(product.id)}>×</button>
          </article>;
          })}
        </div>
      </>}
    </main>
  </div>;
}
