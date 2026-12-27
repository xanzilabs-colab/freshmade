"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { requireSavedCustomerSession } from "@/lib/customer-session";
import { useRealtimeRow } from "@/lib/realtime/useRealtimeRow";

const items = [
  { href: "/order", label: "Eats", icon: "eats" },
  { href: "/browse", label: "Shop", icon: "shops" },
  { href: "/orders", label: "Orders", icon: "orders" },
  { href: "/account", label: "Profile", icon: "profile" },
  { href: "/parcels", label: "Parcel", icon: "parcel" },
] as const;

const LIVE_STATUSES = ["pending_payment", "confirmed", "scheduled", "awaiting_vendor", "preparing", "ready", "picked_up", "out_for_delivery"];

const navIconAssets = {
  eats: ["/assets/icons-more/eats-unselected.svg", "/assets/icons-more/eats-selected-brand.svg"],
  shops: ["/assets/icons-more/Shops.svg", "/assets/icons-more/Shops-selected.svg"],
  orders: ["/assets/icons-more/orders.svg", "/assets/icons-more/orders-selected-brand.svg"],
  profile: ["/assets/icons-more/profile.svg", "/assets/icons-more/profile-selected-brand.svg"],
} as const;

function NavIcon({ name, active }: { name: (typeof items)[number]["icon"]; active: boolean }) {
  if (name === "parcel") return <Image src="/assets/loader/fetcha-runner-static-brand.svg" alt="" width={24} height={24} className="cm-runner-static-icon" />;
  const [unselected, selected] = navIconAssets[name];
  return <Image key={active ? selected : unselected} src={active ? selected : unselected} alt="" width={24} height={24} className={name === "shops" ? "cm-shops-icon" : name === "orders" ? "cm-orders-icon" : undefined} />;
}

export function CustomerBottomNav() {
  const path = usePathname();
  const [sessionReady, setSessionReady] = useState(false);
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [hasLiveOrder, setHasLiveOrder] = useState(false);

  useEffect(() => {
    let active = true;
    void requireSavedCustomerSession().then((userId) => {
      if (active) {
        setCustomerId(userId);
        setSessionReady(true);
      }
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  const checkLiveOrders = useCallback(async () => {
    try {
      const response = await fetch("/api/orders", { cache: "no-store" });
      if (!response.ok) return;
      const body = await response.json() as { orders?: { status: string }[]; accountRequired?: boolean };
      setHasLiveOrder(!body.accountRequired && (body.orders ?? []).some((order) => LIVE_STATUSES.includes(order.status)));
    } catch { /* dot is optional */ }
  }, []);

  const customerOrdersFilter = customerId ? `customer_id=eq.${customerId}` : undefined;
  useRealtimeRow({ table: "orders", filter: customerOrdersFilter, onChange: checkLiveOrders, enabled: sessionReady && Boolean(customerId) });

  useEffect(() => {
    if (sessionReady) void checkLiveOrders();
  }, [sessionReady, checkLiveOrders, path]);

  const navRef = useRef<HTMLElement | null>(null);
  const itemRefs = useRef<Array<HTMLAnchorElement | null>>([]);
  const [indicator, setIndicator] = useState<{ left: number; width: number } | null>(null);
  const [navHidden, setNavHidden] = useState(false);
  const autoHideOnScroll = path === "/order" || path === "/browse" || path.startsWith("/browse/");
  const activeIndex = items.findIndex((item) => item.href === "/order"
    ? path === "/order" || path.startsWith("/v/")
    : path === item.href || path.startsWith(`${item.href}/`));

  useEffect(() => {
    setNavHidden(false);
    if (!autoHideOnScroll) {
      return;
    }

    let lastScrollY = Math.max(0, window.scrollY);
    let frame = 0;
    const updateVisibility = () => {
      frame = 0;
      const scrollY = Math.max(0, window.scrollY);
      const delta = scrollY - lastScrollY;
      if (Math.abs(delta) < 3) return;
      lastScrollY = scrollY;

      const activeElement = document.activeElement;
      const navHasKeyboardFocus = navRef.current?.contains(activeElement)
        && activeElement instanceof HTMLElement
        && activeElement.matches(":focus-visible");
      setNavHidden(!navHasKeyboardFocus && scrollY > 24 && delta > 0);
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(updateVisibility);
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [autoHideOnScroll, path]);

  useEffect(() => {
    document.documentElement.classList.toggle("cm-customer-nav-hidden", autoHideOnScroll && navHidden);
  }, [autoHideOnScroll, navHidden]);

  useEffect(() => () => {
    document.documentElement.classList.remove("cm-customer-nav-hidden");
  }, []);

  useLayoutEffect(() => {
    if (activeIndex < 0) {
      setIndicator(null);
      return;
    }
    let frame = 0;
    const updateIndicator = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        const nav = navRef.current;
        const activeItem = itemRefs.current[activeIndex];
        if (!nav || !activeItem) return;
        const navRect = nav.getBoundingClientRect();
        const itemRect = activeItem.getBoundingClientRect();
        setIndicator({ left: itemRect.left - navRect.left, width: itemRect.width });
      });
    };
    updateIndicator();
    window.addEventListener("resize", updateIndicator);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(updateIndicator);
    if (navRef.current) observer?.observe(navRef.current);
    for (const item of itemRefs.current) if (item) observer?.observe(item);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", updateIndicator);
      observer?.disconnect();
    };
  }, [activeIndex]);

  useEffect(() => {
    if ("serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js").catch((error: unknown) => console.error("Service worker registration failed.", error));
  }, []);

  if (path === "/cart" || path === "/checkout" || path.startsWith("/dev/")) return null;
  return <nav ref={navRef} aria-label="Customer navigation" aria-hidden={navHidden || undefined} inert={navHidden} className={`cm-tabbar${navHidden ? " cm-tabbar--scroll-hidden" : ""}`} style={{ position: "fixed", left: 0, right: 0, bottom: 0, transform: "none" }}>
    {activeIndex >= 0 && indicator && <span className="cm-tab-indicator" aria-hidden="true" style={{ left: indicator.left, width: indicator.width }} />}
    {items.map((item, index) => {
      const active = item.href === "/order"
        ? path === "/order" || path.startsWith("/v/")
        : path === item.href || path.startsWith(`${item.href}/`);
      return <Link ref={(element) => { itemRefs.current[index] = element; }} key={item.href} href={item.href} prefetch={item.href === "/browse" || item.href === "/orders" ? true : undefined} aria-label={item.label} aria-current={active ? "page" : undefined} className={`cm-tab ${active ? "is-active" : ""}`}>
<span className="cm-tab-icon"><NavIcon name={item.icon} active={active} />{item.href === "/orders" && hasLiveOrder && <span className="cm-tab-live" aria-label="Order in progress" />}</span>
        <span className="cm-tab-label" aria-hidden="true">{item.label}</span>
      </Link>;
    })}
  </nav>;
}
