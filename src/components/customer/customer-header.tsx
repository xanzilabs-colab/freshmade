"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useCart } from "./cart-store";

type Props = {
  locationLabel?: string;
  backHref?: string;
  backLabel?: string;
};

function CartIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4h2l2.2 11.2a2 2 0 0 0 2 1.6h8.5a2 2 0 0 0 1.9-1.4L21 9H6" /><circle cx="10" cy="20" r="1" /><circle cx="18" cy="20" r="1" /></svg>;
}

function PinIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></svg>;
}

export function CustomerHeader({ locationLabel, backHref, backLabel }: Props) {
  const path = usePathname();
  const { lines } = useCart();
  const cartCount = lines.reduce((total, line) => total + line.qty, 0);
  const [selectedLocation, setSelectedLocation] = useState(locationLabel ?? "Add address");

  useEffect(() => {
    function syncLocation(label?: string) {
      if (label) {
        setSelectedLocation(label);
        return;
      }
      try {
        const saved = JSON.parse(localStorage.getItem("freshamade-location") ?? "null") as { label?: string } | null;
        setSelectedLocation(saved?.label?.trim() || locationLabel || "Add address");
      } catch {
        setSelectedLocation(locationLabel || "Add address");
      }
    }
    const onLocationUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{ label?: string }>).detail;
      syncLocation(detail?.label);
    };
    syncLocation();
    window.addEventListener("freshmade:location-updated", onLocationUpdated);
    return () => window.removeEventListener("freshmade:location-updated", onLocationUpdated);
  }, [locationLabel]);

  return <header className="cm-topbar">
    <div className="cm-header-inner">
      <Link className="cm-brand" href="/order"><span className="cm-brand-mark" aria-hidden><svg viewBox="0 0 24 24"><path d="M5 19C5 10 10 5 20 4c0 10-4 15-13 15z" /><path d="m5 19 7-7" /></svg></span>Freshamade</Link>
      {backHref && <Link className="cm-back-link" href={backHref}><span aria-hidden>←</span><span>{backLabel ?? "Back"}</span></Link>}
      <button className="cm-location" type="button" onClick={() => window.dispatchEvent(new CustomEvent("freshmade:open-addresses"))} aria-label="Change delivery address">
        <PinIcon /><span className="cm-location-text"><small>Deliver to</small><strong>{selectedLocation}</strong></span><span className="cm-chevron" aria-hidden>⌄</span>
      </button>
      <nav className="cm-desktop-nav" aria-label="Customer navigation">
        <Link className={path === "/order" ? "is-active" : ""} href="/order">Home</Link>
        <Link className={path.startsWith("/orders") ? "is-active" : ""} href="/orders">Orders</Link>
        <Link className={path.startsWith("/account") ? "is-active" : ""} href="/account">Account</Link>
      </nav>
      <Link className={`cm-cart-link ${cartCount ? "has-items" : ""}`} href="/cart" aria-label={`View cart${cartCount ? `, ${cartCount} items` : ""}`}>
        <CartIcon /><span className="cm-cart-label">Cart</span>
        <span className="cm-cart-count" aria-hidden hidden={!cartCount}>{cartCount}</span>
      </Link>
    </div>
  </header>;
}

export function CustomerPageBack({ href = "/account", label = "Account" }: { href?: string; label?: string }) {
  return <Link className="cm-page-back" href={href}><span aria-hidden>←</span>{label}</Link>;
}
