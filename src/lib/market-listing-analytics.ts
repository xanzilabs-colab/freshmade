"use client";

import { useEffect } from "react";

type ListingType = "product" | "vendor";
type ListingEventType = "view" | "tap";
type ListingEvent = {
  entityType: ListingType;
  entityId: string;
  eventType: ListingEventType;
};

const SESSION_KEY = "fm-market-listing-session";
const LISTING_SELECTOR = "[data-market-listing-view]";
let fallbackSessionId: string | null = null;

function createSessionId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function getSessionId() {
  try {
    const stored = sessionStorage.getItem(SESSION_KEY);
    if (stored) return stored;
    const created = createSessionId();
    sessionStorage.setItem(SESSION_KEY, created);
    return created;
  } catch {
    fallbackSessionId ??= createSessionId();
    return fallbackSessionId;
  }
}

function listingEvent(element: Element, eventType: ListingEventType): ListingEvent | null {
  const entityType = element.getAttribute("data-market-listing-type");
  const entityId = element.getAttribute("data-market-listing-id");
  if ((entityType !== "product" && entityType !== "vendor") || !entityId) return null;
  return { entityType, entityId, eventType };
}

export function useMarketListingAnalytics() {
  useEffect(() => {
    const root = document.querySelector<HTMLElement>(".cm-home");
    if (!root || typeof IntersectionObserver === "undefined") return;

    const sessionId = getSessionId();
    const queue: ListingEvent[] = [];
    const queued = new Set<string>();
    const observed = new WeakSet<Element>();
    let sending = false;
    let retryAfter = 0;

    const enqueue = (event: ListingEvent | null) => {
      if (!event) return;
      const key = `${event.eventType}:${event.entityType}:${event.entityId}`;
      if (queued.has(key)) return;
      queued.add(key);
      queue.push(event);
      if (queue.length >= 24) flush();
    };

    const sendBatch = async (batch: ListingEvent[]) => {
      const response = await fetch("/api/market/engagement", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, events: batch }),
        keepalive: true,
      });
      if (!response.ok) throw new Error(`Listing engagement endpoint returned HTTP ${response.status}.`);
    };

    const flush = (useBeacon = false) => {
      if (sending || queue.length === 0) return;
      if (Date.now() < retryAfter && !useBeacon) return;
      const batch = queue.splice(0, 100);
      const payload = JSON.stringify({ sessionId, events: batch });
      if (useBeacon && navigator.sendBeacon("/api/market/engagement", new Blob([payload], { type: "application/json" }))) return;
      sending = true;
      void sendBatch(batch).catch((error: unknown) => {
        queue.unshift(...batch);
        retryAfter = Date.now() + 15_000;
        console.error("Could not record marketplace listing views or taps.", error);
      }).finally(() => {
        sending = false;
      });
    };

    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting || entry.intersectionRatio < 0.5) continue;
        enqueue(listingEvent(entry.target, "view"));
        observer.unobserve(entry.target);
      }
    }, { threshold: 0.5 });

    const observeListings = (node: Node) => {
      if (!(node instanceof Element)) return;
      if (node.matches(LISTING_SELECTOR) && !observed.has(node)) {
        observed.add(node);
        observer.observe(node);
      }
      node.querySelectorAll(LISTING_SELECTOR).forEach((listing) => {
        if (observed.has(listing)) return;
        observed.add(listing);
        observer.observe(listing);
      });
    };

    observeListings(root);
    const mutations = new MutationObserver((records) => {
      for (const record of records) record.addedNodes.forEach(observeListings);
    });
    mutations.observe(root, { childList: true, subtree: true });

    const onClick = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const tapTarget = target.closest("[data-market-listing-tap]");
      if (tapTarget && root.contains(tapTarget)) enqueue(listingEvent(tapTarget, "tap"));
    };
    const onPageHide = () => flush(true);
    root.addEventListener("click", onClick);
    window.addEventListener("pagehide", onPageHide);
    const timer = window.setInterval(() => flush(), 2500);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener("pagehide", onPageHide);
      root.removeEventListener("click", onClick);
      mutations.disconnect();
      observer.disconnect();
      flush(true);
    };
  }, []);
}
