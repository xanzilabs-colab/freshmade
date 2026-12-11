"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { CategoryIcon } from "@/components/category-icon";
import { CustomerHeader, CustomerPageBack } from "./customer-header";
import { FavouriteLoadingSkeleton } from "./customer-loading-skeletons";
import { ensureCustomerSession } from "@/lib/customer-session";

type FavoriteVendor = {
  id: string;
  slug: string;
  business_name: string;
  public_area_label: string | null;
  logo: string | null;
  cover: string | null;
  is_open: boolean;
  accepts_delivery: boolean;
  accepts_collection: boolean;
  category: { name: string } | null;
};

type FavoriteLoadResult = { vendorIds?: string[]; error?: string };
type MarketResult = { vendors?: FavoriteVendor[]; error?: string };

function HeartIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.8 8.7c0 5.2-8.8 11-8.8 11S3.2 13.9 3.2 8.7A4.7 4.7 0 0 1 12 6.2a4.7 4.7 0 0 1 8.8 2.5Z" /></svg>;
}

export function CustomerFavourites() {
  const [vendors, setVendors] = useState<FavoriteVendor[] | null>(null);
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
        const favouritesResponse = await fetch("/api/customer/favorites", { cache: "no-store" });
        const favourites = await favouritesResponse.json() as FavoriteLoadResult;
        if (!favouritesResponse.ok) throw new Error(favourites.error ?? "Could not load your favourites.");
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

  const count = vendors?.length ?? 0;

  return <div className="customer-app cm-account-page">
    <CustomerHeader />
    <main className="cm-page cm-favourites-page">
      <CustomerPageBack />
      <header className="cm-favourites-heading">
        <p className="cm-eyebrow">YOUR SAVED SHOPS</p>
        <div><h1>Favourites</h1>{vendors && <span>{count}</span>}</div>
        <p>All the local places you love, together in one place.</p>
      </header>

      {message && <p className="cm-account-message" role="status">{message}</p>}
      {actionError && <p className="cm-form-error" role="alert">{actionError}</p>}
      {error && <section className="cm-empty-state" role="alert">
        <h2>Couldn’t load your favourites</h2>
        <p>{error}</p>
        <button type="button" className="cm-button cm-button--small" onClick={() => setReloadCount((current) => current + 1)}>Try again</button>
      </section>}

      {loading && !vendors && <div className="cm-favourites-grid" role="status" aria-label="Loading favourites" aria-busy="true">
        {[1, 2, 3].map((item) => <FavouriteLoadingSkeleton key={item} />)}
      </div>}

      {!loading && !error && vendors?.length === 0 && <section className="cm-empty-state">
        <span className="cm-favourites-empty-icon"><HeartIcon /></span>
        <h2>Your next favourite is out there</h2>
        <p>Tap the heart on a shop to save it here for later.</p>
        <Link className="cm-button" href="/order">Explore local shops</Link>
      </section>}

      {!error && Boolean(vendors?.length) && <div className="cm-favourites-grid">
        {vendors?.map((vendor) => <article className="cm-favourite-card" key={vendor.id}>
          <Link className="cm-favourite-card-link" href={`/v/${vendor.slug}`}>
            <div className="cm-favourite-photo">
              {vendor.cover
                ? <Image src={vendor.cover} alt="" fill sizes="(max-width: 639px) 100vw, (max-width: 1023px) 50vw, 33vw" unoptimized />
                : <CategoryIcon name={vendor.category?.name} className="h-12 w-12" />}
              <span className={`cm-open-status ${vendor.is_open ? "is-open" : "is-closed"}`}>{vendor.is_open ? "Open now" : "Closed now"}</span>
            </div>
            <div className="cm-favourite-copy">
              <div><h2>{vendor.business_name}</h2><p>{vendor.category?.name ?? "Local shop"} · {vendor.public_area_label ?? "Lebowakgomo"}</p></div>
              <span aria-hidden="true">›</span>
            </div>
            <div className="cm-favourite-methods">
              {vendor.accepts_delivery && <span>Delivery</span>}
              {vendor.accepts_collection && <span>Collection</span>}
            </div>
          </Link>
          <button
            type="button"
            className="cm-favourite-heart"
            aria-label={`Remove ${vendor.business_name} from favourites`}
            aria-pressed="true"
            disabled={removingId === vendor.id}
            onClick={() => void removeFavourite(vendor.id)}
          ><HeartIcon /></button>
        </article>)}
      </div>}
    </main>
  </div>;
}
