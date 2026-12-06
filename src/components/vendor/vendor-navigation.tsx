"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

const primaryLinks = [
  { href: "/vendor", label: "Overview" },
  { href: "/vendor/orders", label: "Orders" },
  { href: "/vendor/menu", label: "Menu" },
  { href: "/vendor/promotions", label: "Promotions" },
  { href: "/vendor/wallet", label: "Wallet" },
];

const moreLinks = [
  { href: "/vendor/analytics", label: "Analytics" },
  { href: "/vendor/reports", label: "Reports" },
  { href: "/vendor/share", label: "Share your shop" },
  { href: "/vendor/settings/hours", label: "Opening hours" },
  { href: "/vendor/settings/fulfilment", label: "Delivery & collection" },
  { href: "/vendor/settings/location", label: "Pickup location" },
  { href: "/vendor/settings/bank", label: "Bank details" },
  { href: "/vendor/settings/profile", label: "Business profile" },
];

const allLinks = [...primaryLinks, ...moreLinks];

function isActive(pathname: string, href: string) {
  return href === "/vendor" ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
}

export function VendorNavigation() {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    if (!mobileOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [mobileOpen]);

  const activePath = pathname ?? "/vendor";
  if (activePath.startsWith("/vendor/demo/")) {
    return (
      <header className="vendor-header">
        <div className="vendor-nav wrap">
          <Link className="vendor-brand" href="/" aria-label="Freshamade home">
            <span className="vendor-brand-mark" aria-hidden="true" />
            <span>freshamade</span>
          </Link>
          <Link className="vendor-nav-cta" href="/vendor">Open workspace</Link>
        </div>
      </header>
    );
  }

  return (
    <header className="vendor-header">
      <div className="vendor-nav wrap">
        <Link className="vendor-brand" href="/vendor" aria-label="Freshamade vendor home">
          <span className="vendor-brand-mark" aria-hidden="true" />
          <span>freshamade</span>
        </Link>
        <nav className="vendor-desktop-nav" aria-label="Vendor workspace">
          {primaryLinks.map((item) => (
            <Link key={item.href} href={item.href} onClick={() => setMobileOpen(false)} className={isActive(activePath, item.href) ? "active" : undefined} aria-current={isActive(activePath, item.href) ? "page" : undefined}>
              {item.label}
            </Link>
          ))}
          <details className="vendor-more">
            <summary className={moreLinks.some((item) => isActive(activePath, item.href)) ? "active" : undefined}>Manage</summary>
            <nav className="vendor-more-menu" aria-label="Manage your shop">
              {moreLinks.map((item) => (
                <Link key={item.href} href={item.href} onClick={() => setMobileOpen(false)} className={isActive(activePath, item.href) ? "active" : undefined} aria-current={isActive(activePath, item.href) ? "page" : undefined}>
                  {item.label}
                </Link>
              ))}
            </nav>
          </details>
        </nav>
        <div className="vendor-nav-actions">
          <Link className="vendor-nav-cta" href="/vendor/settings">Shop settings</Link>
          <button
            type="button"
            className="vendor-menu-toggle"
            aria-label={mobileOpen ? "Close navigation" : "Open navigation"}
            aria-expanded={mobileOpen}
            aria-controls="vendor-mobile-drawer"
            onClick={() => setMobileOpen((open) => !open)}
          >
            <span /><span /><span />
          </button>
        </div>
      </div>
      {mobileOpen && (
        <>
          <button className="vendor-mobile-scrim" type="button" aria-label="Close navigation" onClick={() => setMobileOpen(false)} />
          <aside className="vendor-mobile-drawer" id="vendor-mobile-drawer" role="dialog" aria-modal="true" aria-label="Vendor navigation">
            <div className="vendor-mobile-top">
              <span className="vendor-brand"><span className="vendor-brand-mark" aria-hidden="true" />freshamade</span>
              <button type="button" className="vendor-mobile-close" onClick={() => setMobileOpen(false)} aria-label="Close navigation">×</button>
            </div>
            <nav aria-label="Vendor workspace">
              {allLinks.map((item) => (
                <Link key={item.href} href={item.href} className={isActive(activePath, item.href) ? "active" : undefined} aria-current={isActive(activePath, item.href) ? "page" : undefined}>
                  {item.label}
                </Link>
              ))}
            </nav>
            <Link className="button vendor-mobile-settings" href="/vendor/settings" onClick={() => setMobileOpen(false)}>Shop settings</Link>
          </aside>
        </>
      )}
    </header>
  );
}
