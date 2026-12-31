"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { AppPermissionPrompt } from "@/components/permissions/app-permissions";
import { RoleNotificationBell } from "@/components/notifications/role-notification-bell";
import { vendorSubscriptionState } from "@/lib/vendor-subscription-status";

const I = (d: string) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);

const tabs = [
  { href: "/vendor", label: "Home", icon: "M3 11l9-8 9 8M5 10v10h14V10" },
  { href: "/vendor/orders", label: "Orders", icon: "M6 2h12v20l-3-2-3 2-3-2-3 2zM9 7h6M9 11h6M9 15h4" },
  { href: "/vendor/menu", label: "Menu", icon: "M4 10a8 5.5 0 0 1 16 0zM3 13h18M5 19h14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z" },
  { href: "/vendor/wallet", label: "Earnings", icon: "M3 7h18v13H3zM3 7l2-4h14l2 4M16 13h5" },
];

const moreGroups = [
  { title: "ACCOUNT", links: [["/vendor/account", "Account and sign out"]] },
  { title: "GROW YOUR SHOP", links: [["/vendor/promotions", "Promotions & Ads"], ["/vendor/promotion-banners", "Homepage banners"], ["/vendor/share", "Share your shop"]] },
  { title: "MONEY", links: [["/vendor/subscriptions", "Subscriptions"], ["/vendor/wallet", "Earnings and payouts"], ["/vendor/analytics", "Insights"], ["/vendor/reports", "Reports"]] },
  { title: "HELP", links: [["/vendor/help", "Support inbox"]] },
  { title: "SHOP SETTINGS", links: [["/vendor/settings/profile", "Business profile"], ["/vendor/settings/security", "Sign-in methods"], ["/vendor/settings/hours", "Opening hours"], ["/vendor/settings/fulfilment", "Delivery and collection"], ["/vendor/settings/location", "Location"], ["/vendor/settings/bank", "Bank details"]] },
] as const;

type SupportTicketsResponse = { unreadCount?: number; error?: string };

function isActive(path: string, href: string) {
  return href === "/vendor" ? path === href : path === href || path.startsWith(`${href}/`);
}

export function VendorNavigation() {
  const pathname = usePathname() ?? "/vendor";
  const skipCampaignCapabilityLookup = pathname.startsWith("/vendor/login")
    || pathname.startsWith("/vendor/google-signup")
    || pathname.startsWith("/vendor/claim/")
    || pathname.startsWith("/vendor/demo/");
  const [more, setMore] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notificationError, setNotificationError] = useState("");
  const [subscriptionStatus, setSubscriptionStatus] = useState<"Trial" | "Active" | "Expired" | "Paused" | null>(null);
  const [canManageAdCampaigns, setCanManageAdCampaigns] = useState<boolean | null>(null);
  const [capabilityError, setCapabilityError] = useState("");
  const [onlyPayShap, setOnlyPayShap] = useState(false);

  useEffect(() => { setMore(false); }, [pathname]);
  useEffect(() => {
    let active = true;
    void fetch("/api/payments/config", { cache: "no-store" })
      .then(async (response) => {
        const body = await response.json() as { onlyPayShap?: boolean };
        if (response.ok && active) setOnlyPayShap(body.onlyPayShap === true);
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (skipCampaignCapabilityLookup) {
      setCanManageAdCampaigns(null);
      return;
    }
    let active = true;
    setCanManageAdCampaigns(null);
    setCapabilityError("");
    void fetch("/api/vendor/capabilities", { cache: "no-store" })
      .then(async (response) => {
        const body = await response.json() as { canManageAdCampaigns?: boolean; error?: string };
        if (!response.ok) throw new Error(body.error ?? "Could not verify promotions access.");
        if (typeof body.canManageAdCampaigns !== "boolean") throw new Error("Could not verify promotions access.");
        if (active) setCanManageAdCampaigns(body.canManageAdCampaigns);
      })
      .catch((reason) => {
        if (!active) return;
        setCapabilityError(reason instanceof Error ? reason.message : "Could not verify promotions access.");
      });
    return () => { active = false; };
  }, [skipCampaignCapabilityLookup]);
  useEffect(() => {
    if (pathname.startsWith("/vendor/login") || pathname.startsWith("/vendor/google-signup") || pathname.startsWith("/vendor/claim/")) return;
    let active = true;
    const loadUnreadCount = async () => {
      try {
        const response = await fetch("/api/support/tickets", { cache: "no-store" });
        const body = await response.json() as SupportTicketsResponse;
        if (!response.ok) throw new Error(body.error ?? "Could not load support notifications.");
        if (!active) return;
        setUnreadCount(Math.max(0, body.unreadCount ?? 0));
        setNotificationError("");
      } catch (reason) {
        if (!active) return;
        setNotificationError(reason instanceof Error ? reason.message : "Could not load support notifications.");
      }
    };
    void loadUnreadCount();
    const timer = window.setInterval(() => void loadUnreadCount(), 60_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [pathname]);
  useEffect(() => {
    if (pathname.startsWith("/vendor/login") || pathname.startsWith("/vendor/google-signup") || pathname.startsWith("/vendor/claim/")) return;
    let active = true;
    async function loadSubscriptionStatus() {
      try {
        const response = await fetch("/api/vendor/subscriptions", { cache: "no-store" });
        const body = await response.json() as { subscription?: { subscription_plan: string; subscription_ends_at: string; is_store_active: boolean } };
        if (!response.ok || !active || !body.subscription) return;
        const state = vendorSubscriptionState(body.subscription.subscription_plan, body.subscription.subscription_ends_at, body.subscription.is_store_active);
        setSubscriptionStatus(state === "expired" ? "Expired" : state === "trial" ? "Trial" : state === "paused" ? "Paused" : "Active");
      } catch {
        if (active) setSubscriptionStatus(null);
      }
    }
    void loadSubscriptionStatus();
    return () => { active = false; };
  }, [pathname]);
  useEffect(() => {
    if (!more) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setMore(false); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [more]);

  const brand = (
    <>
      <Image className="vendor-brand-logo" src="/fetcha-assets/logo-primary.png" alt="Fetcha" width={2314} height={584} priority />
      <em>Vendor</em>
    </>
  );

  if (pathname.startsWith("/vendor/demo/")) {
    return <header className="vendor-header"><div className="vendor-nav"><Link className="vendor-brand" href="/">{brand}</Link><span className="vendor-sp" /><Link className="vendor-nav-cta" href="/vendor">Open workspace</Link></div></header>;
  }

  const moreActive = !tabs.some((t) => isActive(pathname, t.href));
  const visibleTabs = tabs.filter((tab) => !(onlyPayShap && tab.href === "/vendor/wallet"));

  return (
    <>
      <header className="vendor-header">
        <div className="vendor-nav">
          <Link className="vendor-brand" href="/vendor" aria-label="Fetcha Vendor home">{brand}</Link>
          <span className="vendor-sp" />
          {!pathname.startsWith("/vendor/login") && !pathname.startsWith("/vendor/google-signup") && !pathname.startsWith("/vendor/claim/") && <RoleNotificationBell role="vendor" />}
        </div>
      </header>
      <nav className="vendor-tabbar" aria-label="Primary">
        {visibleTabs.map((t) => (
          <Link key={t.href} href={t.href} className={`vendor-tab ${isActive(pathname, t.href) ? "on" : ""}`} aria-current={isActive(pathname, t.href) ? "page" : undefined}>
            {I(t.icon)}{t.label}
          </Link>
        ))}
        <button type="button" className={`vendor-tab ${moreActive || more ? "on" : ""}`} onClick={() => setMore(true)} aria-haspopup="dialog">
          {unreadCount > 0 && <span className="vendor-tab-badge" aria-label={`${unreadCount} unread support notifications`}>{unreadCount > 99 ? "99+" : unreadCount}</span>}
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" /></svg>More
        </button>
      </nav>
      {more && (
        <button type="button" className="vendor-ov" aria-label="Close menu" onClick={() => setMore(false)}>
          <div className="vendor-sheet" role="dialog" aria-modal="true" aria-label="More" onClick={(e) => e.stopPropagation()}>
            <div className="grab" />
            <h2 style={{ fontFamily: '"Bricolage Grotesque",sans-serif', fontWeight: 800, fontSize: 23, letterSpacing: "-.03em" }}>More</h2>
            {notificationError && <p className="vendor-notification-error" role="alert">{notificationError}</p>}
            {capabilityError && <p className="vendor-notification-error" role="alert">{capabilityError}</p>}
            {moreGroups.map((g) => (
              <div key={g.title}>
                <div className="vendor-grp">{g.title}</div>
                {g.links.filter(([href]) => (href !== "/vendor/promotions" || canManageAdCampaigns !== null)
                  && !(onlyPayShap && (href === "/vendor/wallet" || href === "/vendor/settings/bank"))).map(([href, defaultLabel]) => {
                  const label = href === "/vendor/promotions" && canManageAdCampaigns === false
                    ? "Shop visibility"
                    : defaultLabel;
                  return (
                    <Link key={href} href={href} className="vendor-lr">
                      {label}
                      {href === "/vendor/subscriptions" && subscriptionStatus && <span className="vendor-notification-count">{subscriptionStatus}</span>}
                      {href === "/vendor/help" && unreadCount > 0 && <span className="vendor-notification-count" aria-label={`${unreadCount} unread`}>{unreadCount > 99 ? "99+" : unreadCount}</span>}
                      <span className="ch">›</span>
                    </Link>
                  );
                })}
              </div>
            ))}
          </div>
        </button>
      )}
      {!pathname.startsWith("/vendor/login") && !pathname.startsWith("/vendor/google-signup") && !pathname.startsWith("/vendor/claim/") && <AppPermissionPrompt app="vendor" />}
    </>
  );
}