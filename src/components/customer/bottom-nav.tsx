"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { requireSavedCustomerSession } from "@/lib/customer-session";
import { useRealtimeRefresh } from "@/lib/realtime/use-realtime-refresh";

const items = [
  { href: "/order", label: "Home", icon: "home" },
  { href: "/browse", label: "Browse", icon: "browse" },
  { href: "/order?search=1", label: "Search", icon: "search" },
  { href: "/orders", label: "Orders", icon: "orders" },
  { href: "/account", label: "Profile", icon: "account" },
  { href: "/parcels", label: "Parcel", icon: "parcel" },
] as const;

const LIVE_STATUSES = ["pending_payment", "awaiting_vendor", "preparing", "ready", "picked_up", "out_for_delivery"];

function NavIcon({ name }: { name: (typeof items)[number]["icon"] }) {
  if (name === "home") return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 11 9-8 9 8" /><path d="M5 10v10h14V10M9 20v-6h6v6" /></svg>;
  if (name === "browse") return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.5 4.5M8 10.8h5.5M10.8 8v5.5" /></svg>;
  if (name === "search") return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.5 4.5" /></svg>;
  if (name === "parcel") return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 7 9-4 9 4-9 4zM3 7v10l9 4 9-4V7M12 11v10M7.5 5l9 4" /></svg>;
  if (name === "orders") return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" /><path d="M9 8h6M9 12h6M9 16h4" /></svg>;
  return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21c1-4 4-6 8-6s7 2 8 6" /></svg>;
}

export function CustomerBottomNav() {
  const path = usePathname();
  const [sessionReady, setSessionReady] = useState(false);
  const [hasLiveOrder, setHasLiveOrder] = useState(false);

  useEffect(() => {
    let active = true;
    void requireSavedCustomerSession().then(() => { if (active) setSessionReady(true); }).catch(() => undefined);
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

  useRealtimeRefresh({ channelName: "customer-nav-live-orders", table: "orders", onChange: checkLiveOrders, enabled: sessionReady, pollIntervalMs: 15000 });

  useEffect(() => {
    if (sessionReady) void checkLiveOrders();
  }, [sessionReady, checkLiveOrders, path]);

  const navRef = useRef<HTMLElement | null>(null);
  const itemRefs = useRef<Array<HTMLAnchorElement | null>>([]);
  const [indicator, setIndicator] = useState<{ left: number; width: number } | null>(null);
  const activeIndex = Math.max(0, items.findIndex((item) => item.href === "/order"
    ? path === "/order" || path.startsWith("/v/")
    : item.icon === "search"
      ? false
      : path === item.href || path.startsWith(`${item.href}/`)));

  useLayoutEffect(() => {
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

  if (path === "/checkout" || path.startsWith("/dev/")) return null;
  return <nav ref={navRef} aria-label="Customer navigation" className="cm-tabbar">
    <span className="cm-tab-indicator" aria-hidden="true" style={indicator ? { left: indicator.left, width: indicator.width } : { left: 5, width: 0 }} />
    {items.map((item, index) => {
      const active = item.href === "/order"
        ? path === "/order" || path.startsWith("/v/")
        : item.icon === "search"
          ? false
          : path === item.href || path.startsWith(`${item.href}/`);
      return <Link ref={(element) => { itemRefs.current[index] = element; }} key={item.href} href={item.href} onClick={(event) => {
        if (item.icon === "search" && path === "/order") {
          event.preventDefault();
          window.dispatchEvent(new CustomEvent("freshmade:open-search"));
        }
      }} aria-label={item.label} aria-current={active ? "page" : undefined} className={`cm-tab ${active ? "is-active" : ""}`}>
<span className="cm-tab-icon"><NavIcon name={item.icon} />{item.href === "/orders" && hasLiveOrder && !active && <span className="cm-tab-live" aria-label="Order in progress" />}</span>
        <span className="cm-tab-label" aria-hidden="true">{item.label}</span>
      </Link>;
    })}
  </nav>;
}
