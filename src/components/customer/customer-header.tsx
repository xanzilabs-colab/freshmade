"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { reverseGeocode } from "@/lib/geocoding";
import { useCart } from "./cart-store";

type Props = {
  locationLabel?: string;
  onOpenSearch?: () => void;
  compact?: boolean;
  scrolled?: boolean;
};

type SelectedLocation = { lat?: number; lng?: number; accuracy?: number; label?: string; isCurrentLocation?: boolean };

function coordinateLocationLabel() {
  return "Current location";
}

function isUnresolvedLocationLabel(label: string) {
  return /address not found|address unavailable|finding address|pin set on map|^-?\d+(?:\.\d+)?,\s*-?\d+(?:\.\d+)?$/i.test(label.trim());
}

function SearchIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.5 4.5" /></svg>;
}

function PinIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></svg>;
}

export function CustomerHeader({ locationLabel, onOpenSearch, compact = false, scrolled = false }: Props) {
  const path = usePathname();
  const router = useRouter();
  const { lines } = useCart();
  const cartCount = lines.reduce((total, line) => total + line.qty, 0);
  const headerRef = useRef<HTMLElement | null>(null);
  const wasCompactRef = useRef(false);
  const metricsTransitioningRef = useRef(false);
  const [selectedLocation, setSelectedLocation] = useState(locationLabel ?? "Add address");
  const [headerMetricsReady, setHeaderMetricsReady] = useState(false);

  useEffect(() => {
    let active = true;
    let lookupId = 0;
    let lookupController: AbortController | null = null;
    let resolvedLocationKey: string | null = null;

    function syncLocation(location?: SelectedLocation) {
      lookupController?.abort();
      lookupController = null;
      const currentLookupId = ++lookupId;
      let selected = location;
      if (!selected) {
        try {
          selected = JSON.parse(localStorage.getItem("freshamade-location") ?? "null") as SelectedLocation | undefined;
        } catch {
          setSelectedLocation(locationLabel || "Add address");
          return;
        }
      }

      const label = selected?.label?.trim();
      const lat = selected?.lat;
      const lng = selected?.lng;
      const locationKey = typeof lat === "number" && typeof lng === "number"
        ? `${lat}:${lng}:${selected?.accuracy ?? ""}`
        : "";
      const needsAddressLookup = label === "Current location"
        || label === "Near you"
        || (selected?.isCurrentLocation === true && resolvedLocationKey !== locationKey);
      if (needsAddressLookup && typeof lat === "number" && Number.isFinite(lat) && typeof lng === "number" && Number.isFinite(lng)) {
        const controller = new AbortController();
        lookupController = controller;
        setSelectedLocation("Finding address…");
        const saveLabel = (resolvedLabel: string) => {
          if (!active || currentLookupId !== lookupId) return;
          resolvedLocationKey = locationKey;
          const detail = { ...selected, label: resolvedLabel, isCurrentLocation: true };
          setSelectedLocation(resolvedLabel);
          try {
            localStorage.setItem("freshamade-location", JSON.stringify(detail));
          } catch (reason) {
            console.error("Could not save the resolved delivery address.", reason);
          }
          window.dispatchEvent(new CustomEvent("freshmade:location-updated", { detail }));
        };
        const showLocationFallback = () => {
          if (!active || currentLookupId !== lookupId) return;
          setSelectedLocation(coordinateLocationLabel());
        };
        void reverseGeocode(lat, lng, controller.signal, selected?.accuracy).then((address) => {
          if (address?.formattedAddress) saveLabel(address.formattedAddress);
          else showLocationFallback();
        }).catch(() => {
          if (!controller.signal.aborted) showLocationFallback();
        });
        return;
      }

      setSelectedLocation(label && !isUnresolvedLocationLabel(label)
        ? label
        : typeof lat === "number" && Number.isFinite(lat) && typeof lng === "number" && Number.isFinite(lng)
          ? coordinateLocationLabel()
          : locationLabel || "Add address");
    }

    const onLocationUpdated = (event: Event) => {
      const detail = (event as CustomEvent<SelectedLocation>).detail;
      syncLocation(detail);
    };
    syncLocation();
    window.addEventListener("freshmade:location-updated", onLocationUpdated);
    return () => {
      active = false;
      lookupController?.abort();
      window.removeEventListener("freshmade:location-updated", onLocationUpdated);
    };
  }, [locationLabel]);

  useEffect(() => {
    const header = headerRef.current;
    if (!header) return;
    if (compact) {
      wasCompactRef.current = true;
      metricsTransitioningRef.current = true;
      return;
    }
    const brandName = header?.querySelector<HTMLElement>(".cm-brand-name");
    const location = header?.querySelector<HTMLElement>(".cm-location");
    if (!brandName || !location) return;
    const expanding = wasCompactRef.current || metricsTransitioningRef.current;
    wasCompactRef.current = false;
    const measure = () => {
      if (metricsTransitioningRef.current) return;
      header.style.setProperty("--cm-brand-name-width", `${brandName.getBoundingClientRect().width}px`);
      header.style.setProperty("--cm-location-width", `${location.getBoundingClientRect().width}px`);
      setHeaderMetricsReady(true);
    };
    const finishExpansion = () => {
      metricsTransitioningRef.current = false;
      measure();
    };
    const onTransitionEnd = (event: TransitionEvent) => {
      if (event.target === header && event.propertyName === "--cm-header-progress") finishExpansion();
    };
    let transitionFallback: ReturnType<typeof setTimeout> | undefined;
    if (expanding) {
      metricsTransitioningRef.current = true;
      header.addEventListener("transitionend", onTransitionEnd);
      transitionFallback = setTimeout(finishExpansion, 400);
    } else {
      metricsTransitioningRef.current = false;
      measure();
    }
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(brandName);
    observer?.observe(location);
    observer?.observe(header.querySelector(".cm-header-inner") ?? header);
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      header.removeEventListener("transitionend", onTransitionEnd);
      if (transitionFallback) clearTimeout(transitionFallback);
      window.removeEventListener("resize", measure);
    };
  }, [compact, selectedLocation]);

  return <header ref={headerRef} className={`cm-topbar${compact ? " is-compact" : ""}${scrolled ? " is-scrolled" : ""}${headerMetricsReady ? " is-transform-ready" : ""}`}>
    <div className="cm-header-inner">
      <Link className="cm-brand" href="/order" aria-label="Freshamade home"><span className="cm-brand-mark" aria-hidden><svg viewBox="0 0 24 24"><path d="M5 19C5 10 10 5 20 4c0 10-4 15-13 15z" /><path d="m5 19 7-7" /></svg></span><span className="cm-brand-name">Freshamade</span></Link>
      <button className="cm-location" type="button" tabIndex={compact ? -1 : undefined} aria-hidden={compact} onClick={() => window.dispatchEvent(new CustomEvent("freshmade:open-addresses"))} aria-label={`Delivery address: ${selectedLocation}. Change delivery address`}>
        <PinIcon /><span className="cm-location-text"><small>Deliver to</small><strong>{selectedLocation}</strong></span><span className="cm-chevron" aria-hidden>⌄</span>
      </button>
      <span className="cm-header-spacer" aria-hidden="true" />
      <button className="cm-search-open" type="button" aria-label="Search menu" onClick={() => onOpenSearch ? onOpenSearch() : router.push("/order?search=1")}>
        <SearchIcon /><span className="cm-search-label">Search dishes or local stores</span>
      </button>
      {cartCount > 0 && <Link className="cm-header-cart" href="/cart" aria-label={`Cart, ${cartCount} ${cartCount === 1 ? "item" : "items"}`}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4h2l2.2 11.2a2 2 0 0 0 2 1.6h8.5a2 2 0 0 0 1.9-1.4L21 9H6" /><circle cx="10" cy="20" r="1" /><circle cx="18" cy="20" r="1" /></svg>
        <span className="cm-header-cart-count">{cartCount}</span>
      </Link>}
      <nav className="cm-desktop-nav" aria-label="Customer navigation">
        <Link className={path === "/order" ? "is-active" : ""} href="/order">Home</Link>
        <Link className={path.startsWith("/browse") ? "is-active" : ""} href="/browse">Browse</Link>
        <Link href="/order?search=1" onClick={(event) => {
          if (path === "/order" && onOpenSearch) {
            event.preventDefault();
            onOpenSearch();
          }
        }}>Search</Link>
        <Link className={path.startsWith("/parcels") ? "is-active" : ""} href="/parcels">Parcels</Link>
        <Link className={path.startsWith("/orders") ? "is-active" : ""} href="/orders">Orders</Link>
        <Link className={path.startsWith("/account") ? "is-active" : ""} href="/account">Account</Link>
      </nav>
    </div>
  </header>;
}

export function CustomerPageBack({ href = "/account", label = "Account" }: { href?: string; label?: string }) {
  return <Link className="cm-page-back" href={href}><span aria-hidden>{"<"}</span>{label}</Link>;
}
