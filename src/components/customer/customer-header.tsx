"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { reverseGeocode } from "@/lib/maps/tomtom";
import { useCart } from "./cart-store";

type Props = {
  locationLabel?: string;
  onOpenSearch?: () => void;
  compact?: boolean;
  scrolled?: boolean;
};

type SelectedLocation = { lat?: number; lng?: number; accuracy?: number; label?: string; street?: string; landmark?: string; isCurrentLocation?: boolean };

function coordinateLocationLabel() {
  return "Current location";
}

function streetAddressLabel(location?: SelectedLocation) {
  const street = location?.street?.trim() || location?.landmark?.trim();
  if (street) return street.split(",")[0].trim();
  const label = location?.label?.trim();
  if (!label || isUnresolvedLocationLabel(label)) return "";
  return label.split(",")[0].trim();
}

function isUnresolvedLocationLabel(label: string) {
  return /address not found|address unavailable|finding address|pin set on map|^-?\d+(?:\.\d+)?,\s*-?\d+(?:\.\d+)?$/i.test(label.trim());
}

function ChevronDownIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>;
}

function LocationPinIcon() {
  return <svg className="cm-location-pin" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z" />
    <circle cx="12" cy="10" r="2.5" />
  </svg>;
}

export function CustomerHeader({ locationLabel, onOpenSearch, compact = false, scrolled = false }: Props) {
  const path = usePathname();
  const { lines, ready } = useCart();
  const cartCount = lines.reduce((total, line) => total + line.qty, 0);
  const [selectedLocation, setSelectedLocation] = useState(streetAddressLabel({ label: locationLabel }) || "Add address");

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
          setSelectedLocation(streetAddressLabel({ label: locationLabel }) || "Add address");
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
        setSelectedLocation(coordinateLocationLabel());
        const saveLabel = (resolvedLabel: string, street: string) => {
          if (!active || currentLookupId !== lookupId) return;
          resolvedLocationKey = locationKey;
          const detail = { ...selected, label: resolvedLabel, street, isCurrentLocation: true };
          setSelectedLocation(streetAddressLabel(detail) || coordinateLocationLabel());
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
        void reverseGeocode(lat, lng, controller.signal).then((address) => {
          if (address?.formattedAddress) saveLabel(address.formattedAddress, address.street);
          else showLocationFallback();
        }).catch(() => {
          if (!controller.signal.aborted) showLocationFallback();
        });
        return;
      }

      setSelectedLocation(streetAddressLabel(selected)
        || streetAddressLabel({ label: locationLabel })
        || (typeof lat === "number" && Number.isFinite(lat) && typeof lng === "number" && Number.isFinite(lng)
          ? coordinateLocationLabel()
          : "Add address"));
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

  return <header className={`cm-topbar${compact ? " is-compact" : ""}${scrolled ? " is-scrolled" : ""}`}>
    <div className="cm-header-inner">
      <button className="cm-location" type="button" tabIndex={compact ? -1 : undefined} aria-hidden={compact} onClick={() => window.dispatchEvent(new CustomEvent("freshmade:open-addresses"))} aria-label={`Delivery address: ${selectedLocation}. Change delivery address`}>
        <LocationPinIcon /><span className="cm-location-text"><strong>{selectedLocation}</strong></span><ChevronDownIcon />
      </button>
      <span className="cm-header-spacer" aria-hidden="true" />
      <Link className="cm-cart-open" href="/cart" aria-label={ready && cartCount > 0 ? `Cart, ${cartCount} items` : "Cart"}>
        <Image src="/assets/icons-more/cart-brand.svg" alt="" width={24} height={24} />
        {ready && cartCount > 0 && <span className="cm-cart-count" aria-hidden="true">{cartCount > 99 ? "99+" : cartCount}</span>}
      </Link>
      <nav className="cm-desktop-nav" aria-label="Customer navigation">
        <Link className={path === "/order" ? "is-active" : ""} href="/order">Eats</Link>
        <Link className={path.startsWith("/browse") ? "is-active" : ""} href="/browse">Shop</Link>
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
