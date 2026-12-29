"use client";

import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from "react";
import type { Map as GLMap, Marker, GeoJSONSource } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { zar } from "@/lib/money";
import { displayProductName } from "@/lib/product-display";
import { useCart } from "./cart-store";
import { Loader } from "@/components/ui/loader";
import { optionSummary } from "@/lib/product-options";
import { requireSavedCustomerSession } from "@/lib/customer-session";
import type { CustomerOrder } from "@/lib/customer-order-cache";
import { useRealtimeRow } from "@/lib/realtime/useRealtimeRow";
import { usePolling } from "@/lib/polling/usePolling";
import { formatOrderNumber } from "@/lib/order-number";
import { customerOrderStatusLabel } from "@/lib/customer-order-status";
import { elapsedOrderMinutes, estimateOrderCompletion, fallbackDrivingMinutes, formatOrderDuration } from "@/lib/order-estimates";
import { loadMapLibre } from "@/lib/maps/maplibre-worker";
import { route as fetchRoadRoute } from "@/lib/maps/tomtom";
import { ReviewOrderForm } from "./review-order-form";
import { PushSubscribe } from "./push-subscribe";

type Point = { lat: number; lng: number };
type SupportStatus = { eligible: boolean; existingTicket: { id: string; number: number } | null };
/** GET /api/orders/[id] should return this as `tracking`. Every field is optional. */
export type TrackingDetails = {
  shop?: Point | null; home?: Point | null; driver?: Point | null; driverPhone?: string | null;
  routeEtaMinutes?: number | null; address?: string | null; driverNote?: string | null;
  paymentMethod?: string | null; paymentStatus?: string | null;
  subtotalCents?: number | null; deliveryFeeCents?: number | null; serviceFeeCents?: number | null; tipAmountCents?: number | null; discountCents?: number | null;
  timeline?: Record<string, string | null>;
};

const STAGE: Record<string, number> = { pending_payment: 0, confirmed: 0, scheduled: 0, awaiting_vendor: 0, preparing: 1, ready: 2, picked_up: 3, out_for_delivery: 4, delivered: 5, collected: 5 };
const HEAD = ["Order sent", "Preparing your food", "Ready for pickup", "Order collected", "On the way", "Delivered"];
const TONE = ["#F7F1E6", "#E8F6F3", "#F7F1E6", "#A7E6E1", "#E8F6F3", "#A7E6E1"];
const art = (name: string) => `/fetcha-assets/tracking/${name}.webp`;
const ART = [["sent-1", "sent-2"], ["preparing-1"], ["ready-1", "ready-2"], ["collected-1"], ["on-the-way-1"], ["delivered-1"]];
// Development only, so the map can be seen before the API sends coordinates.
const DEMO = process.env.NODE_ENV !== "production" ? { shop: { lat: -23.8585, lng: 29.3862 }, home: { lat: -23.869, lng: 29.4035 } } : null;

const time = (iso?: string | null) => iso ? new Intl.DateTimeFormat("en-ZA", { hour: "2-digit", minute: "2-digit" }).format(new Date(iso)) : "";
const metres = (a: Point, b: Point) => Math.hypot(a.lat - b.lat, (a.lng - b.lng) * Math.cos(a.lat * Math.PI / 180)) * 111_320;
const driverCacheKey = (orderId: string) => `freshmade-tracking-driver:${orderId}`;
const routeCacheKey = (orderId: string) => `freshmade-tracking-route:${orderId}`;
const tracksDriverLocation = (status: string) => status === "picked_up" || status === "out_for_delivery";

function isPoint(value: unknown): value is Point {
  if (!value || typeof value !== "object" || !("lat" in value) || !("lng" in value)) return false;
  return typeof value.lat === "number" && Number.isFinite(value.lat) && Math.abs(value.lat) <= 90
    && typeof value.lng === "number" && Number.isFinite(value.lng) && Math.abs(value.lng) <= 180;
}

function isRouteCoordinates(value: unknown): value is [number, number][] {
  return Array.isArray(value) && value.length >= 2 && value.every((coordinate) =>
    Array.isArray(coordinate) && coordinate.length === 2
    && typeof coordinate[0] === "number" && Number.isFinite(coordinate[0]) && Math.abs(coordinate[0]) <= 180
    && typeof coordinate[1] === "number" && Number.isFinite(coordinate[1]) && Math.abs(coordinate[1]) <= 90);
}

function readCachedDriver(orderId: string) {
  try {
    const raw = sessionStorage.getItem(driverCacheKey(orderId));
    if (!raw) return null;
    const cached = JSON.parse(raw) as { point?: unknown; savedAt?: unknown };
    if (!isPoint(cached.point) || typeof cached.savedAt !== "number" || Date.now() - cached.savedAt > 12 * 60 * 60_000) return null;
    return cached.point;
  } catch (reason) {
    console.warn("Could not read the cached driver location.", reason);
    return null;
  }
}

function cacheDriver(orderId: string, point: Point) {
  try {
    sessionStorage.setItem(driverCacheKey(orderId), JSON.stringify({ point, savedAt: Date.now() }));
  } catch (reason) {
    console.warn("Could not cache the driver location for this browser session.", reason);
  }
}

function readCachedRoute(orderId: string, home: Point) {
  try {
    const raw = sessionStorage.getItem(routeCacheKey(orderId));
    if (!raw) return null;
    const cached = JSON.parse(raw) as { home?: unknown; coordinates?: unknown; savedAt?: unknown };
    if (!isPoint(cached.home) || !isRouteCoordinates(cached.coordinates)
      || typeof cached.savedAt !== "number" || Date.now() - cached.savedAt > 12 * 60 * 60_000
      || metres(cached.home, home) > 10) return null;
    return cached.coordinates;
  } catch (reason) {
    console.warn("Could not read the cached order route.", reason);
    return null;
  }
}

function cacheRoute(orderId: string, home: Point, coordinates: [number, number][]) {
  try {
    sessionStorage.setItem(routeCacheKey(orderId), JSON.stringify({ home, coordinates, savedAt: Date.now() }));
  } catch (reason) {
    console.warn("Could not cache the order route for this browser session.", reason);
  }
}

function clearTrackingCache(orderId: string) {
  try {
    sessionStorage.removeItem(driverCacheKey(orderId));
    sessionStorage.removeItem(routeCacheKey(orderId));
  } catch (reason) {
    console.warn("Could not clear the cached order tracking data.", reason);
  }
}

function bearingBetween(from: Point, to: Point) {
  const radians = Math.PI / 180;
  const lat1 = from.lat * radians;
  const lat2 = to.lat * radians;
  const deltaLng = (to.lng - from.lng) * radians;
  const y = Math.sin(deltaLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2)
    - Math.sin(lat1) * Math.cos(lat2) * Math.cos(deltaLng);
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}

function routeBearingAt(point: Point, coordinates: [number, number][]) {
  if (coordinates.length < 2) return null;
  const longitudeScale = 111_320 * Math.cos(point.lat * Math.PI / 180);
  let nearestDistance = Number.POSITIVE_INFINITY;
  let nearestBearing: number | null = null;
  for (let index = 0; index < coordinates.length - 1; index += 1) {
    const [fromLng, fromLat] = coordinates[index];
    const [toLng, toLat] = coordinates[index + 1];
    const from = {
      x: (fromLng - point.lng) * longitudeScale,
      y: (fromLat - point.lat) * 111_320,
    };
    const to = {
      x: (toLng - point.lng) * longitudeScale,
      y: (toLat - point.lat) * 111_320,
    };
    const segment = { x: to.x - from.x, y: to.y - from.y };
    const lengthSquared = segment.x ** 2 + segment.y ** 2;
    if (lengthSquared < 1) continue;
    const progress = Math.max(0, Math.min(1, -(from.x * segment.x + from.y * segment.y) / lengthSquared));
    const distance = Math.hypot(from.x + progress * segment.x, from.y + progress * segment.y);
    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearestBearing = bearingBetween({ lat: fromLat, lng: fromLng }, { lat: toLat, lng: toLng });
    }
  }
  return nearestBearing;
}

// Sheet height that stays visible when closed. Keep in step with .otk-sheet in the CSS.
const PEEK = 240;

const ICONS = {
  placed: "M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6",
  preparing: "M5 10h14v7a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3zM3 10h18M9 3v3M15 3v3",
  way: "M3 17a3 3 0 1 0 6 0a3 3 0 1 0-6 0M15 17a3 3 0 1 0 6 0a3 3 0 1 0-6 0M6 17l4-7h6l2 7M10 10 8 7H5M14 10l1-4h3",
  ready: "M5 8h14l-1 13H6zM9 8V6a3 3 0 0 1 6 0v2",
  done: "M3 11l9-8 9 8M5 10v10h14V10M10 20v-6h4v6",
  check: "M5 12l5 5 9-10",
};

function Icon({ d }: { d: string }) {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
}

// col = which of the 4 horizontal slots a step sits in. short = its horizontal label.
// Ready, picked up and on the way share slot 2 when closed, and split apart when open.
type Step = { key: string; name: string; short: string; icon: string; col: number };
const DELIVERY_STEPS: Step[] = [
  { key: "awaiting_vendor", name: "Order placed", short: "Order placed", icon: ICONS.placed, col: 0 },
  { key: "preparing", name: "Being prepared", short: "Preparing", icon: ICONS.preparing, col: 1 },
  { key: "ready", name: "Ready for driver pickup", short: "Ready for pickup", icon: ICONS.ready, col: 2 },
  { key: "picked_up", name: "Driver picked up", short: "Picked up", icon: ICONS.ready, col: 2 },
  { key: "out_for_delivery", name: "On the way", short: "On the way", icon: ICONS.way, col: 2 },
  { key: "delivered", name: "Delivered", short: "Delivered", icon: ICONS.done, col: 3 },
];
const SHOP_DELIVERY_STEPS: Step[] = [
  { key: "awaiting_vendor", name: "Order received", short: "Order received", icon: ICONS.placed, col: 0 },
  { key: "preparing", name: "Checking your items", short: "Checking items", icon: ICONS.preparing, col: 1 },
  { key: "ready", name: "Order ready", short: "Order ready", icon: ICONS.ready, col: 2 },
  { key: "picked_up", name: "Driver picked up", short: "Picked up", icon: ICONS.ready, col: 2 },
  { key: "out_for_delivery", name: "On the way", short: "On the way", icon: ICONS.way, col: 2 },
  { key: "delivered", name: "Delivered", short: "Delivered", icon: ICONS.done, col: 3 },
];
const COLLECTION_STEPS: Step[] = [
  { key: "awaiting_vendor", name: "Order placed", short: "Order placed", icon: ICONS.placed, col: 0 },
  { key: "preparing", name: "Being prepared", short: "Preparing", icon: ICONS.preparing, col: 1 },
  { key: "ready", name: "Ready for pickup", short: "Ready", icon: ICONS.ready, col: 2 },
  { key: "delivered", name: "Collected", short: "Collected", icon: ICONS.done, col: 3 },
];
const SHOP_COLLECTION_STEPS: Step[] = [
  { key: "awaiting_vendor", name: "Order received", short: "Order received", icon: ICONS.placed, col: 0 },
  { key: "preparing", name: "Checking your items", short: "Checking items", icon: ICONS.preparing, col: 1 },
  { key: "ready", name: "Order ready", short: "Order ready", icon: ICONS.ready, col: 2 },
  { key: "delivered", name: "Collected", short: "Collected", icon: ICONS.done, col: 3 },
];

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const smooth = (k: number) => k * k * (3 - 2 * k);

/** Lays out the tracker. v = 0 is horizontal (sheet closed), 1 is vertical (sheet open). */
function morphTracker(box: HTMLElement, v: number) {
  const column = box.clientWidth / 4;
  const nodes = box.querySelectorAll<HTMLElement>(".otk-node");
  const labels = box.querySelectorAll<HTMLElement>(".otk-label");
  const details = box.querySelectorAll<HTMLElement>(".otk-detail");
  const lines = box.querySelectorAll<HTMLElement>(".otk-link");
  const points = Array.from(nodes, (node, i) => {
    const k = smooth(clamp(v * 1.25 - i * 0.05)); // each step leaves a beat after the one before
    const col = Number(node.dataset.col);
    return { k, x: mix(column * (col + 0.5), 20, Math.pow(k, 0.8)), y: mix(18, 22 + i * 54, Math.pow(k, 1.25)) };
  });
  points.forEach(({ k, x, y }, i) => {
    const spin = Math.sin(Math.PI * k);
    const front = nodes[i].dataset.front === "1"; // the step that represents its slot when closed
    nodes[i].style.transform = `translate(${x}px,${y}px) scale(${1 + 0.18 * spin}) rotate(${-20 * spin}deg)`;
    nodes[i].style.opacity = String(front ? 1 : clamp(k * 4));
    nodes[i].style.zIndex = front ? "2" : "1";
    const label = labels[i];
    label.dataset.full = k >= 0.5 ? "1" : ""; // swaps wording while the label is faded out
    label.style.fontSize = `${mix(11, 15, k)}px`;
    label.style.transform = `translate(${x + mix(-label.offsetWidth / 2, 32, k)}px,${y + mix(24, -18, k)}px)`;
    label.style.opacity = String(front || k >= 0.5 ? Math.max(0, 1 - 1.15 * spin) : 0);
    const shown = clamp((k - 0.7) / 0.3);
    details[i].style.transform = `translate(${x + 32 + (1 - shown) * 14}px,${y + 2}px)`;
    details[i].style.opacity = String(shown);
  });
  lines.forEach((line, i) => {
    const a = points[i], b = points[i + 1], dx = b.x - a.x, dy = b.y - a.y;
    line.style.width = `${Math.hypot(dx, dy)}px`;
    line.style.transform = `translate(${a.x}px,${a.y}px) rotate(${Math.atan2(dy, dx)}rad)`;
  });
  box.style.height = `${mix(68, 22 + (nodes.length - 1) * 54 + 30, smooth(clamp(v)))}px`;
}

function TrackingMap({ orderId, shop, home, driver, driverTrackingActive, onRouteDurationChange }: {
  orderId: string;
  shop?: Point | null;
  home?: Point | null;
  driver?: Point | null;
  driverTrackingActive: boolean;
  onRouteDurationChange: (minutes: number | null) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<GLMap | null>(null);
  const markers = useRef<Record<string, Marker>>({});
  const fitted = useRef("");
  const initialFocus = useRef(shop ?? home ?? driver);
  const routeOrigin = driverTrackingActive ? driver : driver ?? shop;
  const routeOriginRef = useRef(routeOrigin);
  routeOriginRef.current = routeOrigin;
  const routeDestinationRef = useRef(home);
  routeDestinationRef.current = home;
  const routeOriginBucket = routeOrigin
    ? `${Math.round(routeOrigin.lat * 500)},${Math.round(routeOrigin.lng * 500)}`
    : "";
  const [ready, setReady] = useState(false);
  const [mapError, setMapError] = useState("");
  const [routeError, setRouteError] = useState("");
  const [routeCoordinates, setRouteCoordinates] = useState<[number, number][]>([]);
  const driverRotation = useRef<number | null>(null);
  const liveRouteCoordinates = useMemo<[number, number][]>(() => {
    if (routeCoordinates.length < 2 || !routeOrigin || !home) return routeCoordinates;
    return [
      [routeOrigin.lng, routeOrigin.lat],
      ...routeCoordinates,
      [home.lng, home.lat],
    ];
  }, [routeCoordinates, routeOrigin, home]);
  const driverBearing = useMemo(() => {
    if (!driver) return null;
    return routeBearingAt(driver, routeCoordinates) ?? (home ? bearingBetween(driver, home) : null);
  }, [driver, home, routeCoordinates]);
  const lib = useRef<typeof import("maplibre-gl") | null>(null);

  useEffect(() => {
    let dead = false;
    let loaded = false;
    let reportedError = false;
    let instance: GLMap | null = null;
    let resizeObserver: ResizeObserver | null = null;
    void loadMapLibre().then((gl) => {
      if (dead || !box.current) return;
      lib.current = gl;
      const focus = initialFocus.current;
      const m = new gl.Map({
        container: box.current,
        style: "https://tiles.openfreemap.org/styles/positron",
        center: focus ? [focus.lng, focus.lat] : [29.4689, -23.9045],
        zoom: focus ? 13 : 12,
        pitch: 55,
        bearing: -18,
        attributionControl: { compact: true },
        maxTileCacheSize: 256,
      });
      instance = m;
      map.current = m;
      resizeObserver = new ResizeObserver(() => m.resize());
      resizeObserver.observe(box.current);
      m.on("style.load", () => {
        loaded = true;
        setMapError("");
        m.resize();
        setReady(true);
      });
      m.on("error", (event) => {
        if (loaded || reportedError) return;
        reportedError = true;
        console.error("Order tracking map failed to load.", event.error);
        setMapError("The map could not start. Please try reloading this page.");
      });
    }).catch((reason: unknown) => {
      if (dead) return;
      console.error("Could not initialize the order tracking map.", reason);
      setMapError("The map could not start. Please try reloading this page.");
    });
    return () => {
      dead = true;
      resizeObserver?.disconnect();
      instance?.remove();
      if (map.current === instance) map.current = null;
      markers.current = {};
    };
  }, []);

  useEffect(() => {
    const m = map.current, gl = lib.current;
    if (!ready || !m || !gl) return;
    for (const [key, point] of [["shop", shop], ["home", home], ["driver", driver]] as const) {
      if (!point) {
        markers.current[key]?.remove();
        delete markers.current[key];
        if (key === "driver") driverRotation.current = null;
        continue;
      }
      if (!markers.current[key]) {
        const el = document.createElement("div");
        el.className = `otk-pin otk-pin--${key}`;
        if (key === "driver" || key === "shop" || key === "home") {
          el.setAttribute("role", "img");
          el.setAttribute("aria-label", key === "driver" ? "Driver location" : key === "shop" ? "Store location" : "Home location");
          const image = document.createElement("img");
          image.src = key === "driver"
            ? "/fetcha-assets/tracking/driver_ping.webp"
            : key === "shop"
              ? "/fetcha-assets/tracking/store-pin.webp"
              : "/fetcha-assets/tracking/home-pin.webp";
          image.alt = "";
          image.draggable = false;
          el.append(image);
          markers.current[key] = new gl.Marker({ element: el, anchor: "bottom" }).setLngLat([point.lng, point.lat]).addTo(m);
        }
      } else markers.current[key].setLngLat([point.lng, point.lat]);
    }
    if (driverBearing !== null) {
      const image = markers.current.driver?.getElement().querySelector("img");
      if (image) {
        const targetRotation = (driverBearing - 180 + 360) % 360;
        const currentRotation = driverRotation.current;
        const rotation = currentRotation === null
          ? targetRotation
          : targetRotation + 360 * Math.round((currentRotation - targetRotation) / 360);
        image.style.transform = `rotate(${rotation}deg)`;
        driverRotation.current = rotation;
      }
    }
    const points = [shop, driver, home].filter(Boolean) as Point[];
    if (!points.length) return;
    // Refit only when the set of places changes, not on every driver ping.
    const key = JSON.stringify([shop, home, Boolean(driver)]);
    if (key === fitted.current) return;
    fitted.current = key;
    const bounds = new gl.LngLatBounds();
    points.forEach((p) => bounds.extend([p.lng, p.lat]));
    m.fitBounds(bounds, {
      padding: { top: 280, bottom: 270, left: 50, right: 50 },
      maxZoom: 15,
      pitch: 55,
      bearing: -18,
      duration: 500,
    });
  }, [ready, shop, home, driver, driverBearing]);

  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    const empty = { type: "FeatureCollection" as const, features: [] };
    if (!m.getSource("route")) {
      m.addSource("route", { type: "geojson", data: empty });
      m.addLayer({
        id: "route",
        type: "line",
        source: "route",
        layout: { "line-join": "round", "line-cap": "round" },
        paint: { "line-color": "#004F50", "line-width": 5 },
      });
    }
    const source = m.getSource("route") as GeoJSONSource;
    const hasRoadRoute = liveRouteCoordinates.length >= 2;
    source.setData(hasRoadRoute
      ? {
        type: "Feature",
        properties: {},
        geometry: { type: "LineString", coordinates: liveRouteCoordinates },
      }
      : empty);
  }, [ready, liveRouteCoordinates]);

  useEffect(() => {
    const m = map.current, gl = lib.current;
    if (!ready || !m || !gl || routeCoordinates.length < 2) return;
    const bounds = new gl.LngLatBounds();
    routeCoordinates.forEach((point) => bounds.extend(point));
    m.fitBounds(bounds, {
      padding: { top: 280, bottom: 270, left: 50, right: 50 },
      maxZoom: 15,
      pitch: 55,
      bearing: -18,
      duration: 500,
    });
  }, [ready, routeCoordinates]);

  useEffect(() => {
    const origin = routeOriginRef.current;
    const destination = routeDestinationRef.current;
    if (!ready || !origin || !destination || !routeOriginBucket) {
      setRouteCoordinates([]);
      setRouteError("");
      onRouteDurationChange(null);
      return;
    }
    const controller = new AbortController();
    setRouteError("");
    onRouteDurationChange(null);
    const cachedRoute = driverTrackingActive ? readCachedRoute(orderId, destination) : null;
    setRouteCoordinates(cachedRoute ?? []);
    void fetchRoadRoute(origin, destination, setRouteError, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      if (result) {
        setRouteCoordinates(result.coordinates);
        onRouteDurationChange(result.durationMinutes);
        if (driverTrackingActive) cacheRoute(orderId, destination, result.coordinates);
      } else {
        if (!cachedRoute) setRouteCoordinates([]);
        onRouteDurationChange(null);
        setRouteError((current) => current || "Road directions are temporarily unavailable.");
      }
    });
    return () => controller.abort();
  }, [ready, routeOriginBucket, home?.lat, home?.lng, orderId, driverTrackingActive, onRouteDurationChange]);

  return <div ref={box} className="otk-map" aria-label="Delivery map">
    {mapError && <p className="otk-map-error" role="status">{mapError}</p>}
    {routeError && <p className="otk-route-error" role="status">{routeError}</p>}
  </div>;
}

export function OrderTracking({ orderId, children }: { orderId: string; children?: ReactNode }) {
  const router = useRouter();
  const cart = useCart();
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [order, setOrder] = useState<CustomerOrder | null>(null);
  const [pin, setPin] = useState<string | null>(null);
  const [info, setInfo] = useState<TrackingDetails>({});
  const onRouteDurationChange = useCallback((minutes: number | null) => {
    setInfo((current) => current.routeEtaMinutes === minutes ? current : { ...current, routeEtaMinutes: minutes });
  }, []);
  const [error, setError] = useState("");
  const [supportStatus, setSupportStatus] = useState<SupportStatus | null>(null);
  const [supportError, setSupportError] = useState("");
  const [open, setOpen] = useState(false);
  const [review, setReview] = useState(false);
  const [variant] = useState(() => Math.random());
  const sheet = useRef<HTMLElement>(null);
  const drag = useRef<{ y: number; base: number; moved: boolean } | null>(null);
  const [track, setTrack] = useState<HTMLDivElement | null>(null);
  const progress = useRef(0);
  const frame = useRef(0);

  const morph = useCallback((v: number) => {
    progress.current = v;
    if (track) morphTracker(track, v);
  }, [track]);

  const morphTo = useCallback((to: number) => {
    cancelAnimationFrame(frame.current);
    const from = progress.current;
    if (from === to || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return morph(to);
    let start: number | undefined;
    const step = (now: number) => {
      start ??= now;
      const k = clamp((now - start) / 750);
      morph(mix(from, to, 1 - Math.pow(1 - k, 3)));
      if (k < 1) frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  }, [morph]);

  // Re-apply after every render, so new steps are positioned before they are painted.
  useLayoutEffect(() => { morph(progress.current); });
  useEffect(() => {
    morphTo(open ? 1 : 0);
    if (!open) sheet.current?.querySelector(".otk-body")?.scrollTo({ top: 0 });
    return () => cancelAnimationFrame(frame.current);
  }, [open, morphTo]);
  useEffect(() => {
    if (!track) return;
    const observer = new ResizeObserver(() => morphTracker(track, progress.current));
    observer.observe(track);
    void document.fonts.ready.then(() => morphTracker(track, progress.current));
    return () => observer.disconnect();
  }, [track]);

  useEffect(() => {
    requireSavedCustomerSession().then(setCustomerId).catch(() => setError("Sign in to see this order."));
  }, []);

  useEffect(() => {
    if (!customerId) return;
    let active = true;
    setSupportStatus(null);
    setSupportError("");
    void fetch(`/api/support/order-status?orderId=${encodeURIComponent(orderId)}`, { cache: "no-store" })
      .then(async (response) => {
        const body = await response.json() as SupportStatus & { error?: string };
        if (!response.ok) throw new Error(body.error ?? "Could not check order help options.");
        if (active) setSupportStatus(body);
      })
      .catch((reason: unknown) => {
        if (!active) return;
        console.error("Could not load order support status.", reason);
        setSupportError("Help options could not be loaded. Please try again shortly.");
      });
    return () => { active = false; };
  }, [customerId, orderId]);

  const reload = useCallback(async (signal?: AbortSignal) => {
    if (!customerId) return;
    try {
      const [list, one] = await Promise.all([
        fetch("/api/orders", { cache: "no-store", signal }),
        fetch(`/api/orders/${orderId}`, { cache: "no-store", signal }),
      ]);
      if (!list.ok) throw new Error("Could not load this order.");
      const found = ((await list.json()) as { orders?: CustomerOrder[] }).orders?.find((o) => o.id === orderId);
      if (!found) throw new Error("Order not found.");
      setOrder(found);
      const driverTrackingActive = tracksDriverLocation(found.status);
      const cachedDriver = driverTrackingActive ? readCachedDriver(orderId) : null;
      if (driverTrackingActive && cachedDriver) {
        setInfo((current) => current.driver ? current : { ...current, driver: cachedDriver });
      } else if (!driverTrackingActive) {
        clearTrackingCache(orderId);
      }
      if (one.ok) {
        const body = (await one.json()) as { pin?: string | null; tracking?: TrackingDetails };
        setPin(body.pin ?? null);
        const tracking = body.tracking ?? {};
        if (driverTrackingActive) {
          setInfo((current) => ({
            ...tracking,
            driver: tracking.driver ?? current.driver ?? cachedDriver,
          }));
          if (tracking.driver) cacheDriver(orderId, tracking.driver);
        } else {
          setInfo(tracking);
        }
      }
      setError("");
    } catch (reason) {
      if (!signal?.aborted) setError(reason instanceof Error ? reason.message : "Could not load this order.");
    }
  }, [customerId, orderId]);

  useEffect(() => { void reload(); }, [reload]);
  const refreshFromRealtime = useCallback(() => { void reload(); }, [reload]);
  useRealtimeRow({ table: "orders", filter: customerId ? `id=eq.${orderId}` : undefined, onChange: refreshFromRealtime, enabled: Boolean(customerId) });
  useRealtimeRow({
    table: "order_tracking_locations",
    filter: `order_id=eq.${orderId}`,
    onChange: refreshFromRealtime,
    enabled: Boolean(customerId),
  });
  usePolling(reload, 5_000, Boolean(customerId), false);

  if (!order) return <div className="otk otk--empty">{error ? <><p role="alert">{error}</p><Link href="/orders">Back to orders</Link></> : <Loader size={88} label="Loading your order…" />}</div>;

  const stage = STAGE[order.status] ?? -1;
  const done = stage === 5, stopped = stage === -1;
  const collection = order.fulfilment === "collection";
  const isShop = order.vendors?.department === "shop";
  const shop = info.shop ?? DEMO?.shop;
  const home = collection ? null : info.home ?? DEMO?.home;
  const driver = !collection && (stage === 3 || stage === 4) ? info.driver : null;
  const helpHref = supportStatus?.existingTicket ? `/account/help/${supportStatus.existingTicket.id}` : `/orders/${orderId}/help`;
  const outside = stage === 4 && Boolean(info.driver && info.home && metres(info.driver, info.home) < 150);
  const name = order.vendors?.business_name ?? "Local shop";
  const head = isShop ? ["Order received", "Checking your items", "Order ready", "Order picked up", "On the way", "Delivered"] : HEAD;
  const title = stopped ? customerOrderStatusLabel(order) : outside ? "Driver outside" : done && collection ? "Collected" : order.status === "pending_payment" ? "Complete your payment" : order.status === "scheduled" ? "Order scheduled" : head[stage];
  const images = ART[Math.max(stage, 0)];
  const image = art(outside ? "outside-1" : images[Math.floor(variant * images.length)]);
  const items = order.order_items.reduce((n, i) => n + i.quantity, 0);
  const thumb = order.order_items.find((i) => i.image_url)?.image_url ?? order.vendor_logo_url;
  const progressSteps = collection
    ? isShop ? SHOP_COLLECTION_STEPS : COLLECTION_STEPS
    : (isShop ? SHOP_DELIVERY_STEPS : DELIVERY_STEPS).map((step) => outside && step.key === "out_for_delivery"
      ? { ...step, name: "I'm outside", short: "I'm outside" }
      : step);
  const current = Math.max(0, progressSteps.findIndex((s) => STAGE[s.key] === stage));
  // Slot 2 shows the live step (ready, picked up or on the way), otherwise "On the way".
  const slotTwo = !collection && (stage === 2 || stage === 3) ? stage : collection ? 2 : 4;
  const say = outside ? "Meet your driver at the door"
    : order.status === "pending_payment" ? "We’ll start once you’ve paid"
    : order.status === "scheduled" ? "We’ll start it in good time"
    : isShop
      ? ["We’ve received your Shop order", "Your items are being checked", collection ? "Your order is ready to collect" : "Your order is ready for pickup", "Your driver has your order", "Your Shop order is on the way", "Your Shop order was delivered"][stage]
      : [`Waiting for ${name} to accept`, `${name} is making it fresh`, collection ? "Come and collect it" : "Waiting for your driver", "Your driver has your order", "Sit tight, it’s coming", "Enjoy your order"][stage];
  const estimateOrigin = info.driver ?? shop;
  const fallbackRouteMinutes = estimateOrigin && home
    ? fallbackDrivingMinutes(metres(estimateOrigin, home))
    : null;
  const estimate = estimateOrderCompletion({
    now: Date.now(),
    readyEta: order.ready_eta,
    scheduledDeliveryAt: order.scheduled_delivery_at,
    status: order.status,
    fulfilment: order.fulfilment,
    prepMinutes: order.prep_minutes,
    defaultPrepMinutes: order.vendors?.default_prep_minutes,
    isImmediate: order.is_immediate,
    routeMinutes: info.routeEtaMinutes ?? fallbackRouteMinutes,
  });
  const actualDuration = elapsedOrderMinutes(order.created_at, order.completed_at);
  const card: { label: string; value: string; chip?: string } =
    done ? {
      label: collection ? "Collected at" : "Delivered at",
      value: time(order.completed_at) || "Done",
      ...(actualDuration === null ? {} : { chip: `${formatOrderDuration(actualDuration)} total` }),
    }
    : outside ? { label: "Driver status", value: "I'm outside" }
    : order.status === "scheduled" ? {
      label: "Scheduled for",
      value: time(order.scheduled_delivery_at) || "Later",
      ...(estimate ? { chip: `~${formatOrderDuration(estimate.remainingMinutes)} remaining` } : {}),
    }
    : order.status === "pending_payment" ? { label: "Payment", value: "Not paid yet" }
    : estimate ? {
      label: collection ? "EST. ready" : "EST. arrival",
      value: time(estimate.estimatedAt),
      chip: `~${formatOrderDuration(estimate.remainingMinutes)} remaining`,
    }
    : { label: "Status", value: head[stage] };

  function reorder() {
    const slug = order!.vendors?.slug;
    if (!slug) return;
    cart.clear();
    for (const item of order!.order_items) {
      const options = item.options_snapshot ?? [];
      cart.add({ productId: item.product_id, vendorId: order!.vendor_id, vendorSlug: slug, vendorName: name, name: displayProductName(item.name_snapshot), priceCents: item.unit_price_cents, qty: item.quantity,
        image: item.image_url ?? null,
        ...(order!.vendors?.department === "shop" ? { department: "shop" } : {}),
        optionIds: options.flatMap((g) => g.options.flatMap((o) => o.option_id ? [o.option_id] : [])), optionSnapshot: options });
    }
    router.push("/cart");
  }

  function backToOrders() {
    router.push("/orders");
    window.setTimeout(() => {
      if (!window.location.pathname.startsWith("/orders")) window.location.assign("/orders");
    }, 300);
  }

  const down = (e: PointerEvent) => {
    // When open, only the handle drags, so the content can scroll.
    if (open && !(e.target as Element).closest(".otk-handle")) return;
    const el = sheet.current!;
    drag.current = { y: e.clientY, base: new DOMMatrix(getComputedStyle(el).transform).m42, moved: false };
  };
  const move = (e: PointerEvent) => {
    const d = drag.current, el = sheet.current!;
    if (!d) return;
    if (e.pointerType === "mouse" && e.buttons === 0) { drag.current = null; return; }
    const delta = e.clientY - d.y;
    if (!d.moved && Math.abs(delta) < 8) return;
    d.moved = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    const max = el.offsetHeight - PEEK;
    const y = Math.min(max, Math.max(0, d.base + delta));
    el.style.transition = "none";
    el.style.transform = `translateY(${y}px)`;
    cancelAnimationFrame(frame.current);
    morph(clamp(1 - y / max));
  };
  const up = (e: PointerEvent) => {
    const d = drag.current, el = sheet.current!;
    drag.current = null;
    if (!d?.moved) return;
    el.style.transition = el.style.transform = "";
    const next = e.type !== "pointercancel" && Math.abs(e.clientY - d.y) > 40 ? e.clientY < d.y : open;
    setOpen(next);
    morphTo(next ? 1 : 0);
  };

  const rows: [string, ReactNode][] = [
    ["Delivery address", info.address], ["Driver note", info.driverNote],
    ["Fulfilment", collection ? "Collection" : "Delivery"], ["Payment", [info.paymentMethod, info.paymentStatus].filter(Boolean).join(" · ")],
    ["Placed", new Intl.DateTimeFormat("en-ZA", { dateStyle: "medium", timeStyle: "short" }).format(new Date(order.created_at))],
  ];

  return <div className="otk">
    <TrackingMap orderId={orderId} shop={shop} home={home} driver={driver} driverTrackingActive={stage === 4} onRouteDurationChange={onRouteDurationChange} />
    <header className="otk-head" style={{ ["--tone" as string]: stopped ? "#E8F6F3" : TONE[stage] }}>
      <div className="otk-nav">
        <button className="otk-round" type="button" aria-label="Back to orders" onClick={backToOrders}>‹</button>
        {supportStatus?.eligible && <Link className="otk-help" href={helpHref}>Help</Link>}
      </div>
      <div className="otk-hero">
        <div><h1>{title}</h1>{!stopped && <p className="otk-say">{say}</p>}</div>
        {!stopped && <Image src={image} alt="" width={180} height={112} unoptimized />}
      </div>
      {!stopped && <div className="otk-island" role="status">
        <span className="otk-island-icon"><Icon d={done ? ICONS.check : progressSteps[current].icon} /></span>
        <div><small>{card.label}</small><strong>{card.value}</strong></div>
        {card.chip && <em>{card.chip}</em>}
      </div>}
      {DEMO && (!info.shop || !info.home) && <small>Demo map locations (development only)</small>}
    </header>

    <section ref={sheet} className={`otk-sheet${open ? " is-open" : ""}`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <button className="otk-handle" type="button" aria-expanded={open} aria-label="Order details" onClick={() => setOpen(!open)}><i /></button>

      <div className="otk-body">
        {!stopped && <div ref={setTrack} className="otk-track" role="list" aria-label="Order progress" onClick={() => setOpen(!open)}>
          {progressSteps.slice(1).map((s, i) => <i key={s.key} className={`otk-link${i < current ? " on" : ""}`} />)}
          {progressSteps.map((s, i) => {
            const state = done || i < current ? "done" : i === current ? "now" : "";
            const front = s.col !== 2 || i === slotTwo;
            return <div key={s.key} role="listitem" aria-current={state === "now" ? "step" : undefined}>
              <span className={`otk-node ${state}`} data-col={s.col} data-front={front ? "1" : ""}><Icon d={state === "done" ? ICONS.check : s.icon} /></span>
              <span className={`otk-label ${state}`}><span className="otk-short">{s.short}</span><span className="otk-full">{s.name}</span></span>
              <span className="otk-detail">{time(info.timeline?.[s.key]) || (state === "done" ? "Done" : state === "now" ? "Now" : "Coming up")}</span>
            </div>;
          })}
        </div>}
        <div className="otk-line">
          {thumb ? <Image className="otk-thumb" src={thumb} alt="" width={52} height={52} unoptimized /> : <span className="otk-thumb" />}
          <div><b>{name}</b><small>{items} {items === 1 ? "item" : "items"} · {zar(order.total_cents)}</small></div>
        </div>
        {!collection && !stopped && <div className="otk-line otk-line--driver">
          <span className="otk-avatar">🛵</span>
          <div><b>{stage >= 3 ? "Fetcha driver" : "Driver not assigned yet"}</b><small>{done ? "Delivered your order" : stage >= 3 ? "Your delivery partner" : "We’ll update you here"}</small></div>
          {info.driverPhone && !done && <a className="otk-round" href={`tel:${info.driverPhone}`} aria-label="Call driver">📞</a>}
        </div>}
        {pin && ["ready", "picked_up", "out_for_delivery"].includes(order.status) && <section>
          <h3>{collection ? "Collection PIN" : "Drop-off PIN"}</h3>
          <div className="otk-pinrow">{[...pin].map((n, i) => <span key={i}>{n}</span>)}</div>
          <small>Only share this PIN when you receive your order.</small>
        </section>}
        {done && !order.is_demo && <section className="otk-rate">
          <h2>How was your food?</h2><small>{name}</small>
          <div>{"★★★★★".split("").map((s, i) => <span key={i} className={i < (order.review_rating ?? 0) ? "on" : ""}>{s}</span>)}</div>
          <button className="otk-cta" type="button" onClick={() => setReview(true)}>{order.has_review ? "Edit review" : "★ Rate order"}</button>
        </section>}
        <section>
          {order.vendors?.slug && <Link className="otk-between" href={`/v/${order.vendors.slug}`}><b>{name}<small>View store</small></b><span>›</span></Link>}
          {isShop
            ? <details className="otk-item-checklist">
              <summary>
                <span>Shopping checklist</span>
                <small>{order.order_items.filter((item) => item.fulfillment_status === "found").length} found · {order.order_items.filter((item) => item.fulfillment_status === "not_found").length} not found</small>
              </summary>
              <div className="otk-shop-checklist-items">
                {order.order_items.map((item, i) => {
                  const status = item.fulfillment_status ?? "pending";
                  return <div className={`otk-shop-item is-${status}`} key={i}>
                    <span className="otk-shop-item-image" aria-hidden="true">
                      {item.image_url ? <Image src={item.image_url} alt="" width={64} height={64} unoptimized /> : <span>□</span>}
                    </span>
                    <div className="otk-shop-item-copy">
                      <b>{displayProductName(item.name_snapshot)}</b>
                      <small>{item.quantity} requested · {zar(item.unit_price_cents)} each</small>
                      {optionSummary(item.options_snapshot ?? []) && <small>{optionSummary(item.options_snapshot ?? [])}</small>}
                    </div>
                    <span className={`otk-shop-item-status is-${status}`}>
                      {status === "found" ? "✓ Found" : status === "not_found" ? "! Not found" : "Checking"}
                    </span>
                  </div>;
                })}
              </div>
            </details>
            : order.order_items.length > 2
              ? <details className="otk-item-checklist">
              <summary>
                <span>Your items</span>
                <small>{items} {items === 1 ? "item" : "items"}</small>
              </summary>
              <div className="otk-shop-checklist-items">
                {order.order_items.map((item, i) => <div className="otk-shop-item" key={i}>
                  <span className="otk-shop-item-image" aria-hidden="true">
                    {item.image_url ? <Image src={item.image_url} alt="" width={64} height={64} unoptimized /> : <span>□</span>}
                  </span>
                  <div className="otk-shop-item-copy">
                    <b>{displayProductName(item.name_snapshot)}</b>
                    <small>{item.quantity} × {zar(item.unit_price_cents)} each</small>
                    {optionSummary(item.options_snapshot ?? []) && <small>{optionSummary(item.options_snapshot ?? [])}</small>}
                  </div>
                  <b className="otk-food-item-total">{zar(item.unit_price_cents * item.quantity)}</b>
                </div>)}
              </div>
              </details>
              : order.order_items.map((item, i) => <div className="otk-item" key={i}>
                <span>{item.quantity}</span>
                <div><b>{displayProductName(item.name_snapshot)}</b><small>{optionSummary(item.options_snapshot ?? [])}</small><small>{zar(item.unit_price_cents)} each</small></div>
                <b>{zar(item.unit_price_cents * item.quantity)}</b>
              </div>)}
        </section>
        <section className="otk-bill">
          {([["Subtotal", info.subtotalCents], ["Delivery fee", info.deliveryFeeCents], ["Service fee", info.serviceFeeCents], ["Driver tip", info.tipAmountCents ? info.tipAmountCents : null], ["Discount", info.discountCents ? -info.discountCents : null]] as const).map(([label, cents]) => cents != null && <p key={label}><span>{label}</span><b>{zar(cents)}</b></p>)}
          <p className="otk-total"><span>Total</span><b>{zar(order.total_cents)}</b></p>
        </section>
        <section>
          <div className="otk-between"><h2>Order details</h2><em>#{formatOrderNumber(order)}</em></div>
          <dl>{rows.map(([label, value]) => value ? <div key={label}><dt>{label}</dt><dd>{value}</dd></div> : null)}</dl>
          {supportStatus?.eligible && <Link className="otk-cta otk-cta--soft" href={helpHref}>
            {supportStatus.existingTicket ? `View your request (T-${supportStatus.existingTicket.number})` : "Get help with this order"}
          </Link>}
          {supportError && <small className="otk-support-error" role="status">{supportError}</small>}
        </section>
        <PushSubscribe appearance="order-switch" />
        {children}
        {(done || stopped) && order.status !== "cancelled" && <button className="otk-cta otk-stick" type="button" onClick={reorder}>↻ Reorder</button>}
      </div>
    </section>
    {review && <ReviewOrderForm orderId={order.id} onClose={() => setReview(false)} onSaved={() => void reload()} />}
  </div>;
}