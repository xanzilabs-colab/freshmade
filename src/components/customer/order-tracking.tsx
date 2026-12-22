"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from "react";
import type { Map as GLMap, Marker, GeoJSONSource } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { zar } from "@/lib/money";
import { useCart } from "./cart-store";
import { Loader } from "@/components/ui/loader";
import { optionSummary } from "@/lib/product-options";
import { requireSavedCustomerSession } from "@/lib/customer-session";
import type { CustomerOrder } from "@/lib/customer-order-cache";
import { useRealtimeRow } from "@/lib/realtime/useRealtimeRow";
import { usePolling } from "@/lib/polling/usePolling";
import { formatOrderNumber } from "@/lib/order-number";
import { customerOrderStatusLabel } from "@/lib/customer-order-status";
import { loadMapLibre } from "@/lib/maps/maplibre-worker";
import { route as fetchRoadRoute } from "@/lib/maps/tomtom";
import { ReviewOrderForm } from "./review-order-form";
import { PushSubscribe } from "./push-subscribe";

type Point = { lat: number; lng: number };
type SupportStatus = { eligible: boolean; existingTicket: { id: string; number: number } | null };
/** GET /api/orders/[id] should return this as `tracking`. Every field is optional. */
export type TrackingDetails = {
  shop?: Point | null; home?: Point | null; driver?: Point | null; driverPhone?: string | null;
  etaMinutes?: number | null; address?: string | null; driverNote?: string | null;
  paymentMethod?: string | null; paymentStatus?: string | null;
  subtotalCents?: number | null; deliveryFeeCents?: number | null; serviceFeeCents?: number | null; discountCents?: number | null;
  timeline?: Record<string, string | null>;
};

const STAGE: Record<string, number> = { pending_payment: 0, confirmed: 0, scheduled: 0, awaiting_vendor: 0, preparing: 1, ready: 2, picked_up: 3, out_for_delivery: 4, delivered: 5, collected: 5 };
const STEPS = [["awaiting_vendor", "Order sent"], ["preparing", "Being prepared"], ["ready", "Ready for pickup"], ["picked_up", "Driver collected"], ["out_for_delivery", "On the way"], ["delivered", "Delivered"]];
const HEAD = ["Order sent", "Preparing your food", "Ready for pickup", "Order collected", "On the way", "Delivered"];
const TONE = ["#FFF4DC", "#FFE7AE", "#FFC149", "#C4ECE4", "#92DCCF", "#92DCCF"];
const art = (name: string) => `/fetcha-assets/tracking/${name}.webp`;
const ART = [["sent-1", "sent-2"], ["preparing-1"], ["ready-1", "ready-2"], ["collected-1"], ["on-the-way-1"], ["delivered-1"]];
// Development only, so the map can be seen before the API sends coordinates.
const DEMO = process.env.NODE_ENV !== "production" ? { shop: { lat: -23.8585, lng: 29.3862 }, home: { lat: -23.869, lng: 29.4035 } } : null;

const time = (iso?: string | null) => iso ? new Intl.DateTimeFormat("en-ZA", { hour: "2-digit", minute: "2-digit" }).format(new Date(iso)) : "";
const metres = (a: Point, b: Point) => Math.hypot(a.lat - b.lat, (a.lng - b.lng) * Math.cos(a.lat * Math.PI / 180)) * 111_320;
const driverCacheKey = (orderId: string) => `freshmade-tracking-driver:${orderId}`;
const routeCacheKey = (orderId: string) => `freshmade-tracking-route:${orderId}`;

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

function TrackingMap({ orderId, shop, home, driver, driverTrackingActive }: {
  orderId: string;
  shop?: Point | null;
  home?: Point | null;
  driver?: Point | null;
  driverTrackingActive: boolean;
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
    for (const [key, point, icon] of [["shop", shop, "🏪"], ["home", home, "🏠"], ["driver", driver, "🛵"]] as const) {
      if (!point) {
        markers.current[key]?.remove();
        delete markers.current[key];
        if (key === "driver") driverRotation.current = null;
        continue;
      }
      if (!markers.current[key]) {
        const el = document.createElement("div");
        el.className = `otk-pin otk-pin--${key}`;
        if (key === "driver") {
          el.setAttribute("role", "img");
          el.setAttribute("aria-label", "Driver location");
          const image = document.createElement("img");
          image.src = "/fetcha-assets/tracking/driver_ping.webp";
          image.alt = "";
          image.draggable = false;
          el.append(image);
          markers.current[key] = new gl.Marker({ element: el, anchor: "bottom" }).setLngLat([point.lng, point.lat]).addTo(m);
        } else {
          el.textContent = icon;
          markers.current[key] = new gl.Marker({ element: el }).setLngLat([point.lng, point.lat]).addTo(m);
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
    m.fitBounds(bounds, { padding: { top: 230, bottom: 250, left: 50, right: 50 }, maxZoom: 15, duration: 500 });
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
        paint: { "line-color": "#2D6762", "line-width": 5 },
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
    m.fitBounds(bounds, { padding: { top: 230, bottom: 250, left: 50, right: 50 }, maxZoom: 15, duration: 500 });
  }, [ready, routeCoordinates]);

  useEffect(() => {
    const origin = routeOriginRef.current;
    const destination = routeDestinationRef.current;
    if (!ready || !origin || !destination || !routeOriginBucket) {
      setRouteCoordinates([]);
      setRouteError("");
      return;
    }
    const controller = new AbortController();
    setRouteError("");
    const cachedRoute = driverTrackingActive ? readCachedRoute(orderId, destination) : null;
    setRouteCoordinates(cachedRoute ?? []);
    void fetchRoadRoute(origin, destination, setRouteError, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      if (result) {
        setRouteCoordinates(result.coordinates);
        if (driverTrackingActive) cacheRoute(orderId, destination, result.coordinates);
      } else {
        if (!cachedRoute) setRouteCoordinates([]);
        setRouteError((current) => current || "Road directions are temporarily unavailable.");
      }
    });
    return () => controller.abort();
  }, [ready, routeOriginBucket, home?.lat, home?.lng, orderId, driverTrackingActive]);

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
  const [error, setError] = useState("");
  const [supportStatus, setSupportStatus] = useState<SupportStatus | null>(null);
  const [supportError, setSupportError] = useState("");
  const [open, setOpen] = useState(false);
  const [showSteps, setShowSteps] = useState(true);
  const [review, setReview] = useState(false);
  const [variant] = useState(() => Math.random());
  const sheet = useRef<HTMLElement>(null);
  const drag = useRef<{ y: number; base: number; moved: boolean } | null>(null);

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
      const cachedDriver = found.status === "out_for_delivery" ? readCachedDriver(orderId) : null;
      if (found.status === "out_for_delivery" && cachedDriver) {
        setInfo((current) => current.driver ? current : { ...current, driver: cachedDriver });
      } else if (found.status !== "out_for_delivery") {
        clearTrackingCache(orderId);
      }
      if (one.ok) {
        const body = (await one.json()) as { pin?: string | null; tracking?: TrackingDetails };
        setPin(body.pin ?? null);
        const tracking = body.tracking ?? {};
        if (found.status === "out_for_delivery") {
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
    enabled: Boolean(customerId) && order?.status === "out_for_delivery",
  });
  usePolling(reload, 5_000, Boolean(customerId), false);

  if (!order) return <div className="otk otk--empty">{error ? <><p role="alert">{error}</p><Link href="/orders">Back to orders</Link></> : <Loader size={88} label="Loading your order…" />}</div>;

  const stage = STAGE[order.status] ?? -1;
  const done = stage === 5, stopped = stage === -1;
  const collection = order.fulfilment === "collection";
  const shop = info.shop ?? DEMO?.shop;
  const home = collection ? null : info.home ?? DEMO?.home;
  const driver = !collection && (stage === 3 || stage === 4) ? info.driver : null;
  const helpHref = supportStatus?.existingTicket ? `/account/help/${supportStatus.existingTicket.id}` : `/orders/${orderId}/help`;
  const outside = stage === 4 && Boolean(info.driver && info.home && metres(info.driver, info.home) < 150);
  const name = order.vendors?.business_name ?? "Local shop";
  const title = stopped ? customerOrderStatusLabel(order) : outside ? "Driver outside" : done && collection ? "Collected" : order.status === "pending_payment" ? "Complete your payment" : order.status === "scheduled" ? "Order scheduled" : HEAD[stage];
  const big = stopped ? "" : done ? time(order.completed_at) : outside ? (pin ? `PIN ${pin}` : "") : order.status === "scheduled" ? time(order.scheduled_delivery_at) : info.etaMinutes != null ? `${info.etaMinutes} min` : "";
  const images = ART[Math.max(stage, 0)];
  const image = art(outside ? "outside-1" : images[Math.floor(variant * images.length)]);
  const items = order.order_items.reduce((n, i) => n + i.quantity, 0);
  const thumb = order.order_items.find((i) => i.image_url)?.image_url ?? order.vendor_logo_url;
  const steps = STEPS.filter(([key]) => !collection || (key !== "picked_up" && key !== "out_for_delivery"));

  function reorder() {
    const slug = order!.vendors?.slug;
    if (!slug) return;
    cart.clear();
    for (const item of order!.order_items) {
      const options = item.options_snapshot ?? [];
      cart.add({ productId: item.product_id, vendorId: order!.vendor_id, vendorSlug: slug, vendorName: name, name: item.name_snapshot, priceCents: item.unit_price_cents, qty: item.quantity,
        ...(order!.vendors?.department === "shop" ? { department: "shop" } : {}),
        optionIds: options.flatMap((g) => g.options.flatMap((o) => o.option_id ? [o.option_id] : [])), optionSnapshot: options });
    }
    router.push("/cart");
  }

  const down = (e: PointerEvent) => {
    const el = sheet.current!;
    drag.current = { y: e.clientY, base: new DOMMatrix(getComputedStyle(el).transform).m42, moved: false };
  };
  const move = (e: PointerEvent) => {
    const d = drag.current, el = sheet.current!;
    if (!d) return;
    const delta = e.clientY - d.y;
    if (!d.moved && Math.abs(delta) < 8) return;
    d.moved = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    el.style.transition = "none";
    el.style.transform = `translateY(${Math.max(0, d.base + delta)}px)`;
  };
  const up = (e: PointerEvent) => {
    const d = drag.current, el = sheet.current!;
    drag.current = null;
    if (!d?.moved) return;
    el.style.transition = el.style.transform = "";
    if (Math.abs(e.clientY - d.y) > 40) setOpen(e.clientY < d.y);
  };

  const rows: [string, ReactNode][] = [
    ["Group order", order.group_service_number], ["Delivery address", info.address], ["Driver note", info.driverNote],
    ["Fulfilment", collection ? "Collection" : "Delivery"], ["Payment", [info.paymentMethod, info.paymentStatus].filter(Boolean).join(" · ")],
    ["Placed", new Intl.DateTimeFormat("en-ZA", { dateStyle: "medium", timeStyle: "short" }).format(new Date(order.created_at))],
  ];

  return <div className="otk">
    <TrackingMap orderId={orderId} shop={shop} home={home} driver={driver} driverTrackingActive={stage === 4} />
    <header className="otk-head" style={{ ["--tone" as string]: stopped ? "#f2f6f6" : TONE[stage] }}>
      <div className="otk-nav">
        <button className="otk-round" type="button" aria-label="Back to orders" onClick={() => router.push("/orders")}>‹</button>
        {supportStatus?.eligible && <Link className="otk-help" href={helpHref}>Help</Link>}
      </div>
      <div className="otk-hero">
        <div><h1>{title}</h1>{big && <p>{big}</p>}</div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {!stopped && <img src={image} alt="" />}
      </div>
      {DEMO && (!info.shop || !info.home) && <small>Demo map locations (development only)</small>}
    </header>

    <section ref={sheet} className={`otk-sheet${open ? " is-open" : ""}`}>
      <div className="otk-grip" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <button className="otk-handle" type="button" aria-expanded={open} aria-label="Order details" onClick={() => setOpen(!open)}><i /></button>
        {!stopped && <div className="otk-seg">{STEPS.map(([key], i) => <i key={key} className={i <= stage ? "on" : ""} />)}</div>}
        <div className="otk-line">
          {thumb ? <img className="otk-thumb" src={thumb} alt="" /> : <span className="otk-thumb" />}
          <div><b>{name}</b><small>{items} {items === 1 ? "item" : "items"} · {zar(order.total_cents)}</small></div>
        </div>
        {!collection && !stopped && <div className="otk-line">
          <span className="otk-avatar">🛵</span>
          <div><b>{stage >= 3 ? "Fetcha driver" : "Driver not assigned yet"}</b><small>{done ? "Delivered your order" : stage >= 3 ? "Your delivery partner" : "We’ll update you here"}</small></div>
          {info.driverPhone && !done && <a className="otk-round" href={`tel:${info.driverPhone}`} aria-label="Call driver">📞</a>}
        </div>}
      </div>

      <div className="otk-body">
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
        {!stopped && <section>
          <div className="otk-between"><h3>{HEAD[stage]}</h3><button type="button" onClick={() => setShowSteps(!showSteps)}>{showSteps ? "Hide" : "Show"}</button></div>
          {showSteps && <ol>{steps.map(([key, label]) => {
            const at = STAGE[key];
            return <li key={key} className={at <= stage ? "on" : ""}><span>{key === "delivered" && collection ? "Collected" : label}</span><time>{time(info.timeline?.[key]) || "–"}</time></li>;
          })}</ol>}
        </section>}
        <section>
          {order.vendors?.slug && <Link className="otk-between" href={`/${order.vendors.department === "shop" ? "shop" : "store"}/${order.vendors.slug}`}><b>{name}<small>View store</small></b><span>›</span></Link>}
          {order.order_items.map((item, i) => <div className="otk-item" key={i}>
            <span>{item.quantity}</span>
            <div><b>{item.name_snapshot}</b><small>{optionSummary(item.options_snapshot ?? [])}</small><small>{zar(item.unit_price_cents)} each</small></div>
            <b>{zar(item.unit_price_cents * item.quantity)}</b>
          </div>)}
        </section>
        <section className="otk-bill">
          {([["Subtotal", info.subtotalCents], ["Delivery fee", info.deliveryFeeCents], ["Service fee", info.serviceFeeCents], ["Discount", info.discountCents ? -info.discountCents : null]] as const).map(([label, cents]) => cents != null && <p key={label}><span>{label}</span><b>{zar(cents)}</b></p>)}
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