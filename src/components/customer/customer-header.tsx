"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

type Props = {
  locationLabel?: string;
  onOpenSearch?: () => void;
};

function SearchIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.5 4.5" /></svg>;
}

function PinIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></svg>;
}

export function CustomerHeader({ locationLabel, onOpenSearch }: Props) {
  const path = usePathname();
  const router = useRouter();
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
      <button className="cm-location" type="button" onClick={() => window.dispatchEvent(new CustomEvent("freshmade:open-addresses"))} aria-label="Change delivery address">
        <PinIcon /><span className="cm-location-text"><small>Deliver to</small><strong>{selectedLocation}</strong></span><span className="cm-chevron" aria-hidden>⌄</span>
      </button>
      <nav className="cm-desktop-nav" aria-label="Customer navigation">
        <Link className={path === "/order" ? "is-active" : ""} href="/order">Home</Link>
        <Link className={path.startsWith("/orders") ? "is-active" : ""} href="/orders">Orders</Link>
        <Link className={path === "/cart" ? "is-active" : ""} href="/cart">Cart</Link>
        <Link className={path.startsWith("/account") ? "is-active" : ""} href="/account">Account</Link>
      </nav>
      <button className="cm-search-open" type="button" aria-label="Search menu" onClick={() => onOpenSearch ? onOpenSearch() : router.push("/order?search=1")}>
        <SearchIcon />
      </button>
    </div>
  </header>;
}

export function CustomerPageBack({ href = "/account", label = "Account" }: { href?: string; label?: string }) {
  return <Link className="cm-page-back" href={href}><span aria-hidden>{"<"}</span>{label}</Link>;
}
