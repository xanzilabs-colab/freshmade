"use client";

import Link from "next/link";
import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import { useDriverPortal } from "./driver-shell";
import { Loader } from "@/components/ui/loader";
import { optionSummary, type OptionSnapshot } from "@/lib/product-options";
import { useRealtimeRow } from "@/lib/realtime/useRealtimeRow";
import { usePolling } from "@/lib/polling/usePolling";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { useAccurateLocation } from "@/hooks/useAccurateLocation";
import type { AccurateLocation } from "@/hooks/useAccurateLocation";
import { googleMapsNavigationUrl, openGoogleMapsNavigation } from "@/lib/navigation";
import { uploadParcelImage } from "@/lib/parcel-images";
import { parcelStatusLabel } from "@/lib/parcel-notifications";
import { DriverShopRuns, type DriverShopRun } from "./driver-shop-runs";
import { formatOrderNumber } from "@/lib/order-number";
import { displayProductName } from "@/lib/product-display";

type Stop = { lat: number | null; lng: number | null; address?: string | null; landmark_note?: string | null; delivery_landmark?: string | null; delivery_note?: string | null; contact_name?: string | null; contact_phone_e164?: string | null };
type Order = {
  id: string;
  number?: number;
  service_number?: string | null;
  status: string;
  isParcel?: boolean;
  parcelId?: string;
  payer?: "sender" | "recipient";
  cashCollectedAt?: string | null;
  paymentCollectedAt?: string | null;
  paymentReceivedMethod?: "cash" | "card" | null;
  imageUrls?: string[];
  pickupImageUrls?: string[];
  is_livestock_order?: boolean;
  total_cents: number;
  amount_received?: number;
  payment_option: string;
  payment_status: string;
  delivery_fee_cents: number;
  driver_payout?: number | null;
  distance_km?: number | null;
  driver_arrived_at?: string | null;
  ready_eta: string | null;
  pickupPin?: string | null;
  demoDeliveryPin?: string | null;
  vendors?: { business_name: string; whatsapp_e164?: string | null };
  order_items: { name_snapshot: string; quantity: number; options_snapshot?: OptionSnapshot[] | null }[];
  pickup?: Stop | null;
  dropoff?: Stop | null;
};
type BoardResponse = { board?: Order[]; active?: Order[]; isDemo?: boolean; error?: string };
type ShopRunResponse = { board?: DriverShopRun[]; active?: DriverShopRun[]; error?: string };
type PickupPhoto = { id: string; file: File; uploadStatus: "uploading" | "uploaded" | "failed" };

const money = (cents: number) => new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR" }).format(cents / 100);
const paymentDue = (order: Order) => Math.max(0, order.total_cents - (order.amount_received ?? 0));
const mapsUrl = (stop: Stop) => stop.lat !== null && stop.lat !== undefined && stop.lng !== null && stop.lng !== undefined
  ? googleMapsNavigationUrl(stop.lat, stop.lng)
  : null;
const deliveryEarning = (order: Order) => {
  if (order.isParcel) {
    const payment = order.payment_status === "paid"
      ? order.paymentReceivedMethod ? `${order.paymentReceivedMethod === "cash" ? "Cash" : "Card"} fare collected` : "Online fare paid"
      : `Fare due from ${order.payer ?? "customer"}`;
    return `${payment} · ${money(order.total_cents)}`;
  }
  const cents = typeof order.driver_payout === "number" && Number.isFinite(order.driver_payout)
    ? Math.round(order.driver_payout * 100)
    : order.delivery_fee_cents;
  const routeDistance = typeof order.distance_km === "number" && order.distance_km > 0
    ? ` · ${order.distance_km.toFixed(1)} km road route`
    : "";
  return `Your delivery earning · ${money(cents)}${routeDistance}`;
};

export function DriverBoard({ view = "board" }: { view?: "board" | "active" }) {
  const { setActiveCount, profile } = useDriverPortal();
  const [board, setBoard] = useState<Order[]>([]);
  const [active, setActive] = useState<Order[]>([]);
  const [shopRunBoard, setShopRunBoard] = useState<DriverShopRun[]>([]);
  const [shopRunActive, setShopRunActive] = useState<DriverShopRun[]>([]);
  const [error, setError] = useState("");
  const [driverId, setDriverId] = useState<string | null>(null);
  const [claiming, setClaiming] = useState<Set<string>>(() => new Set());
  const [isDemo, setIsDemo] = useState(false);
  const [locationError, setLocationError] = useState("");
  const [deliveryType, setDeliveryType] = useState<"orders" | "parcels" | "shop-runs">("orders");
  const { locate, cancel: cancelLocation } = useAccurateLocation();
  const locationRequestInFlight = useRef(false);
  const retryLocationImmediately = useRef(false);
  const sendLocationNow = useRef<(() => Promise<void>) | null>(null);
  const lastLocationSentAt = useRef(0);

  const reload = useCallback(async (signal?: AbortSignal) => {
    try {
      const [response, runResponse] = await Promise.all([
        fetch("/api/driver/board", { cache: "no-store", signal }),
        fetch("/api/driver/shop-runs", { cache: "no-store", signal }),
      ]);
      const [body, runBody] = await Promise.all([
        response.json() as Promise<BoardResponse>,
        runResponse.json() as Promise<ShopRunResponse>,
      ]);
      if (!response.ok) throw new Error(body.error ?? "Could not load delivery orders.");
      if (!runResponse.ok) throw new Error(runBody.error ?? "Could not load Shop Runs.");
      const nextBoard = body.board ?? [];
      const nextActive = body.active ?? [];
      const nextRunBoard = runBody.board ?? [];
      const nextRunActive = runBody.active ?? [];
      setBoard(nextBoard);
      setActive(nextActive);
      setShopRunBoard(nextRunBoard);
      setShopRunActive(nextRunActive);
      setIsDemo(Boolean(body.isDemo));
      setActiveCount(nextActive.length + nextRunActive.length);
      setError("");
    } catch (reason) {
      if (signal?.aborted) return;
      setError(reason instanceof Error ? reason.message : "Could not load the board.");
    }
  }, [setActiveCount]);

  useEffect(() => {
    let active = true;
    void supabaseBrowser().auth.getSession().then(({ data, error: sessionError }) => {
      if (sessionError) throw sessionError;
      if (active) setDriverId(data.session?.user.id ?? null);
    }).catch((reason: unknown) => {
      console.error("Could not identify the signed-in driver for live updates.", reason);
    });
    return () => { active = false; };
  }, []);

  const driverFilter = driverId ? `driver_id=eq.${driverId}` : undefined;
  const refreshOnRealtime = useCallback(() => { void reload(); }, [reload]);
  useRealtimeRow({ table: "parcel_deliveries", filter: driverFilter, onChange: refreshOnRealtime, enabled: Boolean(driverId) });
  useRealtimeRow({ table: "shop_runs", filter: driverFilter, onChange: refreshOnRealtime, enabled: Boolean(driverId) });
  usePolling(reload, 10_000);

  const hasDeliveryInProgress = active.some((order) => order.status === "picked_up" || order.status === "out_for_delivery");
  const shouldShareLocation = Boolean(profile?.is_on_duty || hasDeliveryInProgress);
  const locationIntervalMs = useRef(20_000);
  locationIntervalMs.current = hasDeliveryInProgress ? 5_000 : 20_000;
  useEffect(() => {
    if (profile?.is_demo || isDemo) {
      sendLocationNow.current = null;
      setLocationError("");
      return;
    }
    let active = true;
    const sendLocationPing = async (force = false) => {
      if (!active || (!force && !shouldShareLocation)) return;
      if (!force && Date.now() - lastLocationSentAt.current < locationIntervalMs.current) return;
      if (locationRequestInFlight.current) {
        if (force) retryLocationImmediately.current = true;
        return;
      }
      locationRequestInFlight.current = true;
      try {
        const coords = await locate();
        if (!active) return;
        if (coords.accuracy > 100) return;
        const response = await fetch("/api/driver/ping", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ lat: coords.lat, lng: coords.lng, accuracy: coords.accuracy }),
        });
        if (!response.ok) setLocationError("Location update failed. Check your connection.");
        else {
          lastLocationSentAt.current = Date.now();
          setLocationError("");
        }
      } catch (reason) {
        if (active) setLocationError(reason instanceof Error ? reason.message : "Could not share your location.");
      } finally {
        locationRequestInFlight.current = false;
        if (retryLocationImmediately.current && active) {
          retryLocationImmediately.current = false;
          void sendLocationPing(true);
        }
      }
    };
    sendLocationNow.current = () => sendLocationPing(true);
    if (shouldShareLocation) void sendLocationPing(true);
    const timer = shouldShareLocation
      ? window.setInterval(() => { void sendLocationPing(); }, 5_000)
      : null;
    return () => {
      active = false;
      if (timer !== null) window.clearInterval(timer);
      sendLocationNow.current = null;
      retryLocationImmediately.current = false;
      cancelLocation();
    };
  }, [shouldShareLocation, profile?.is_demo, isDemo, locate, cancelLocation]);

  const requestLocationUpdate = useCallback(async (): Promise<AccurateLocation | null> => {
    try {
      const coords = await locate();
      if (coords.accuracy > 100) {
        setLocationError("Location accuracy is too low. Move to an open area and try again.");
        return null;
      }
      setLocationError("");
      return coords;
    } catch (reason) {
      setLocationError(reason instanceof Error ? reason.message : "Could not share your location.");
      return null;
    }
  }, [locate]);

  async function claim(orderId: string) {
    setClaiming((current) => new Set(current).add(orderId));
    setError("");
    try {
      const selectedOrder = board.find((order) => order.id === orderId);
      const response = await fetch(selectedOrder?.isParcel ? "/api/driver/parcels" : "/api/driver/board", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(selectedOrder?.isParcel ? { parcelId: selectedOrder.parcelId } : { orderId }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not claim this order.");
      if ("vibrate" in navigator) navigator.vibrate(40);
      await reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not claim this order.");
    } finally {
      setClaiming((current) => {
        const next = new Set(current);
        next.delete(orderId);
        return next;
      });
    }
  }

  const activeView = view === "active";
  const orderActive = active.filter((order) => !order.isParcel);
  const parcelActive = active.filter((order) => order.isParcel);
  const orderBoard = board.filter((order) => !order.isParcel);
  const parcelBoard = board.filter((order) => order.isParcel);
  const selectedActive = deliveryType === "orders" ? orderActive : deliveryType === "parcels" ? parcelActive : [];
  const selectedBoard = deliveryType === "orders" ? orderBoard : deliveryType === "parcels" ? parcelBoard : [];
  return <main className="driver-main">
    <div className="driver-page">
      <h1 className="driver-h1">{activeView ? "Active deliveries" : "Delivery board"}</h1>
      <p className="driver-sub">{activeView ? `Your active ${deliveryType.replace("-", " ")} and their next steps.` : `Browse and claim available ${deliveryType.replace("-", " ")}.`}</p>
      <div className="driver-delivery-tabs" role="group" aria-label="Delivery type">
        <button type="button" aria-pressed={deliveryType === "orders"} onClick={() => setDeliveryType("orders")}>
          <span className="driver-delivery-tab-label">Orders</span>
          <span className="driver-delivery-tab-count">{activeView ? orderActive.length : orderBoard.length}</span>
        </button>
        <button type="button" aria-pressed={deliveryType === "parcels"} onClick={() => setDeliveryType("parcels")}>
          <span className="driver-delivery-tab-label">Parcels</span>
          <span className="driver-delivery-tab-count">{activeView ? parcelActive.length : parcelBoard.length}</span>
        </button>
        <button type="button" aria-pressed={deliveryType === "shop-runs"} onClick={() => setDeliveryType("shop-runs")}>
          <span className="driver-delivery-tab-label">Shop Runs</span>
          <span className="driver-delivery-tab-count">{activeView ? shopRunActive.length : shopRunBoard.length}</span>
        </button>
      </div>
      {isDemo && <p className="driver-notice">Demo driver: all deliveries, history, and earnings are fictional. Demo jobs are isolated from real driver offers. GPS sharing, customer notifications, and real payouts are disabled.</p>}
      {!activeView && profile && !profile.is_on_duty && !profile.is_demo && <p className="driver-notice">Available orders stay visible while you are off duty. Turn on duty to share your live location.</p>}
      {profile?.is_livestock_courier && <p className="driver-notice">Dedicated Live Stock van: take each live bird delivery directly from its supplier to the customer. Do not accept another delivery until it is complete.</p>}
      {locationError && <p className="driver-notice">{locationError}</p>}
      {error && <p role="alert" className="driver-notice driver-notice-error">{error}</p>}

      {deliveryType === "shop-runs" ? <DriverShopRuns board={shopRunBoard} active={shopRunActive} onReload={reload} /> : activeView ? <section className="driver-section">
        <div className="driver-section-heading"><h2>Active {deliveryType}</h2><span>{selectedActive.length} active</span></div>
        {selectedActive.length ? selectedActive.map((order) => <DriverOrder key={order.id} order={order} reload={reload} requestLocationUpdate={requestLocationUpdate} />) : <div className="driver-card driver-empty">
          <span className="driver-empty-icon" aria-hidden="true"><BikeIcon /></span>
          <h3>No active {deliveryType}</h3>
          <p>Claim an available {deliveryType === "orders" ? "order" : "parcel"} from your board to see it here.</p>
          <Link className="driver-button driver-button-small driver-button-green" href="/driver">View delivery board</Link>
        </div>}
      </section> : <>
        {selectedActive.length > 0 && <section className="driver-section">
          <div className="driver-section-heading"><h2>Active {deliveryType}</h2><span>{selectedActive.length} active</span></div>
          {selectedActive.map((order) => <DriverOrder key={order.id} order={order} reload={reload} requestLocationUpdate={requestLocationUpdate} />)}
        </section>}
        <section className="driver-section">
          <div className="driver-section-heading"><h2>Available {deliveryType}</h2><span>{selectedBoard.length} nearby</span></div>
          {selectedBoard.length ? selectedBoard.map((order) => <div key={order.id} className="driver-offer">
            <article className="driver-card driver-job">
              <div className="driver-job-head">
                <div><b>{order.vendors?.business_name ?? "Local vendor"}</b><small>{order.isParcel ? `Parcel ${formatOrderNumber(order)}` : `Order #${formatOrderNumber(order)}`} · {order.status === "ready" ? "Ready for pickup" : "Preparing"}{order.is_livestock_order ? " · Direct Live Stock delivery" : ""}</small></div>
                <span
                  className={`driver-chip driver-status-chip ${order.status === "ready" ? "driver-chip-green" : "driver-chip-yellow"}`}
                  aria-label={`Order status: ${order.status === "ready" ? "Ready for pickup" : "Preparing"}`}
                >{order.status === "ready" ? "Ready" : "Preparing"}</span>
              </div>
              {order.pickup && <div className="driver-route"><div className="driver-stop">
                <span className="driver-pin driver-pin-pickup">P</span><div><b>Pickup location</b><small>{order.pickup.landmark_note ?? "Vendor pickup point"}</small></div>
              </div></div>}
              {order.isParcel && <p className="driver-sub">Pickup, destination and contact details appear after you claim this parcel.</p>}
              <div className="driver-items">{order.order_items.map((item, index) => { const options = optionSummary(item.options_snapshot ?? []); return <div key={`${item.name_snapshot}-${index}`}>{item.quantity} × {displayProductName(item.name_snapshot)}{options && <small>{options}</small>}</div>; })}</div>
              {order.isParcel && order.imageUrls?.length ? <div className="driver-parcel-photos" aria-label="Parcel photos">
                {order.imageUrls.map((url, index) => <Image key={url} src={url} alt={`Parcel photo ${index + 1}`} width={180} height={135} unoptimized />)}
              </div> : null}
              <div className="driver-facts"><span className="driver-chip">{deliveryEarning(order)}</span></div>
            </article>
            <button type="button" className="driver-button" aria-busy={claiming.has(order.id)} disabled={claiming.has(order.id)} onClick={() => void claim(order.id)}>{claiming.has(order.id) ? "Claiming…" : "Claim delivery"}</button>
          </div>) : <div className="driver-card driver-empty">
            <span className="driver-empty-icon" aria-hidden="true"><BikeIcon /></span>
            <h3>No available {deliveryType}</h3>
            <p>There are no unassigned {deliveryType} right now. Check back soon.</p>
          </div>}
        </section>
      </>}
    </div>
  </main>;
}

function DriverOrder({ order, reload, requestLocationUpdate }: { order: Order; reload: () => Promise<void>; requestLocationUpdate: () => Promise<AccurateLocation | null> }) {
  const [pinDigits, setPinDigits] = useState(["", "", "", "", "", ""]);
  const [pickupPhotos, setPickupPhotos] = useState<PickupPhoto[]>([]);
  const [pickupPhotoPreviews, setPickupPhotoPreviews] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [keypadOpen, setKeypadOpen] = useState(false);
  const [pickupEvidenceOpen, setPickupEvidenceOpen] = useState(false);
  const pinInputs = useRef<Array<HTMLInputElement | null>>([]);
  const pickupPhotoUploads = useRef(new Map<string, Promise<string>>());
  const cameraInput = useRef<HTMLInputElement | null>(null);
  const galleryInput = useRef<HTMLInputElement | null>(null);
  const pin = pinDigits.join("");
  const steps = ["preparing", "ready", "picked_up", "out_for_delivery"];
  const currentStep = order.status === "out_for_delivery" ? 3 : order.status === "picked_up" ? 2 : order.status === "ready" ? 1 : 0;

  useEffect(() => {
    if (keypadOpen && !pickupEvidenceOpen) pinInputs.current[0]?.focus();
  }, [keypadOpen, pickupEvidenceOpen]);

  useEffect(() => {
    const previews = pickupPhotos.map(({ file }) => URL.createObjectURL(file));
    setPickupPhotoPreviews(previews);
    return () => previews.forEach((url) => URL.revokeObjectURL(url));
  }, [pickupPhotos]);

  function uploadPickupPhoto(photo: PickupPhoto) {
    const pending = pickupPhotoUploads.current.get(photo.id);
    if (pending) return pending;
    setPickupPhotos((current) => current.map((item) => item.id === photo.id ? { ...item, uploadStatus: "uploading" } : item));
    const upload = uploadParcelImage(photo.file, `/api/driver/parcels/${order.parcelId}/photos/upload-url`).then((path) => {
      setPickupPhotos((current) => current.map((item) => item.id === photo.id ? { ...item, uploadStatus: "uploaded" } : item));
      return path;
    }).catch((reason: unknown) => {
      pickupPhotoUploads.current.delete(photo.id);
      setPickupPhotos((current) => current.map((item) => item.id === photo.id ? { ...item, uploadStatus: "failed" } : item));
      throw reason;
    });
    pickupPhotoUploads.current.set(photo.id, upload);
    return upload;
  }

  function addPickupPhotos(files: FileList | null) {
    const selected = Array.from(files ?? []);
    if (pickupPhotos.length + selected.length > 5) {
      setError("Choose no more than five pickup photos.");
      return;
    }
    if (selected.some((file) => !["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024)) {
      setError("Each photo must be JPEG, PNG or WebP and no larger than 5 MB.");
      return;
    }
    setError("");
    const photos = selected.map((file) => ({ id: crypto.randomUUID(), file, uploadStatus: "uploading" as const }));
    setPickupPhotos((current) => [...current, ...photos]);
    for (const photo of photos) {
      void uploadPickupPhoto(photo).catch((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : "Could not upload a pickup photo.");
      });
    }
  }

  function updatePinDigit(index: number, value: string) {
    const digits = value.replace(/\D/g, "").slice(0, 6 - index);
    const next = [...pinDigits];
    if (!digits) {
      next[index] = "";
      setPinDigits(next);
      return;
    }
    for (let offset = 0; offset < digits.length; offset += 1) next[index + offset] = digits[offset];
    setPinDigits(next);
    pinInputs.current[Math.min(index + digits.length, 5)]?.focus();
  }

  function pastePin(event: React.ClipboardEvent<HTMLInputElement>, index: number) {
    const digits = event.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6 - index);
    if (!digits) return;
    event.preventDefault();
    const next = [...pinDigits];
    for (let offset = 0; offset < digits.length; offset += 1) next[index + offset] = digits[offset];
    setPinDigits(next);
    pinInputs.current[Math.min(index + digits.length, 5)]?.focus();
  }

  function navigatePin(event: React.KeyboardEvent<HTMLInputElement>, index: number) {
    if (event.key === "ArrowLeft" && index > 0) {
      event.preventDefault();
      pinInputs.current[index - 1]?.focus();
    } else if (event.key === "ArrowRight" && index < 5) {
      event.preventDefault();
      pinInputs.current[index + 1]?.focus();
    } else if (event.key === "Backspace" && !pinDigits[index] && index > 0) {
      event.preventDefault();
      const next = [...pinDigits];
      next[index - 1] = "";
      setPinDigits(next);
      pinInputs.current[index - 1]?.focus();
    }
  }

  async function act(action: string, handoverPin?: string) {
    setBusy(true);
    setError("");
    try {
      const location = action === "on_the_way" ? await requestLocationUpdate() : null;
      const pickupImagePaths = action === "picked_up"
        ? await Promise.all(pickupPhotos.map(uploadPickupPhoto))
        : [];
      const response = await fetch(order.isParcel ? `/api/driver/parcels/${order.parcelId}` : `/api/driver/orders/${order.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          ...(location ? { lat: location.lat, lng: location.lng, accuracy: location.accuracy } : {}),
          ...(handoverPin ? { pin: handoverPin } : {}),
          ...(action === "picked_up" ? { pickupImagePaths } : {}),
        }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not update delivery.");
      setKeypadOpen(false);
      setPickupEvidenceOpen(false);
      setPinDigits(["", "", "", "", "", ""]);
      if (action === "picked_up") {
        setPickupPhotos([]);
        pickupPhotoUploads.current.clear();
      }
      await reload();
    } catch (reason) {
      setError(reason instanceof TypeError && reason.message === "Failed to fetch"
        ? "Could not reach the server. Check your connection and retry; the parcel status was not changed."
        : reason instanceof Error ? reason.message : "Could not update delivery.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmPayment(outcome: "paid" | "partially_paid" | "not_collected") {
      const method = window.prompt("Payment method received: cash or card");
      if (outcome !== "not_collected" && method !== "cash" && method !== "card") return;
      const amountText = outcome === "not_collected" ? "0" : window.prompt(`Amount received (total ${money(order.total_cents)})`);
      const amountReceived = Math.round(Number(amountText) * 100);
      if (outcome !== "not_collected" && (!Number.isFinite(amountReceived) || amountReceived <= 0)) return;
      const changeGiven = method === "cash" ? Math.round(Number(window.prompt("Change given (R), or 0") ?? 0) * 100) : 0;
      const note = window.prompt(outcome === "not_collected" ? "Reason payment was not collected" : outcome === "partially_paid" ? "Reason for the short payment" : "Payment note (optional)")?.trim() ?? "";
      if ((outcome === "not_collected" || outcome === "partially_paid") && note.length < 3) return;
      setBusy(true);
      setError("");
      try {
        const response = await fetch(`/api/orders/${order.id}/payment`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            outcome,
            method: method === "cash" || method === "card" ? method : undefined,
            amountReceived,
            changeGiven,
            note: note || undefined,
            receiptReference: method === "card" ? window.prompt("Terminal receipt/reference (optional)")?.trim() || undefined : undefined,
          }),
        });
        const body = await response.json() as { error?: string };
        if (!response.ok) throw new Error(body.error ?? "Could not confirm payment.");
        await reload();
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "Could not confirm payment.");
      } finally {
        setBusy(false);
    }
  }

  async function collectCashPayment() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/orders/${order.id}/payment`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          outcome: "paid",
          method: "cash",
          amountReceived: paymentDue(order),
          changeGiven: 0,
          note: "Cash collected at delivery",
        }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not confirm cash payment.");
      await reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not confirm cash payment.");
    } finally {
      setBusy(false);
    }
  }

  return <article className="driver-card driver-job driver-job-active">
    <div className="driver-job-head"><div><b>{order.vendors?.business_name ?? "Local vendor"}</b><small>{order.isParcel ? `Parcel ${formatOrderNumber(order)}` : `Order #${formatOrderNumber(order)}`}</small></div><span className="driver-chip driver-chip-green driver-status-chip" aria-label={order.isParcel ? parcelStatusLabel(order.status, order.driver_arrived_at) : order.status === "ready" ? "Ready for pickup" : order.status.replaceAll("_", " ")}>{order.isParcel ? parcelStatusLabel(order.status, order.driver_arrived_at) : order.status === "ready" ? "Ready" : order.status.replaceAll("_", " ")}</span></div>
    <div className="driver-facts"><span className="driver-chip">{deliveryEarning(order)}</span></div>
    {order.isParcel && <div className="driver-notice">{order.payment_status === "paid"
      ? order.paymentReceivedMethod ? `${order.paymentReceivedMethod === "cash" ? "Cash" : "Card"} fare collected.` : "Online payment received."
      : `Collect the ${order.payment_option === "card_delivery" ? "card" : "cash"} fare from the ${order.payer}.`}</div>}
    {order.driver_arrived_at && order.status === "out_for_delivery" && <div className="driver-notice">You marked yourself outside. The customer and sender have been notified.</div>}
    {["cash_delivery", "card_delivery"].includes(order.payment_option) && <div className="driver-notice">
      <strong>Payment at delivery:</strong> {order.payment_status === "paid" ? "Confirmed paid" : `${money(paymentDue(order))} still to collect`}
    </div>}
    <div className="driver-steps" aria-label={`Delivery progress: ${currentStep + 1} of 4`}>
      {steps.map((step, index) => <i key={step} className={index <= currentStep ? "done" : ""} />)}
    </div>
    {order.demoDeliveryPin && <p className="driver-notice">Demo customer handover code: <strong>{order.demoDeliveryPin}</strong></p>}
    <div className="driver-timeline">
      <div className={currentStep >= 0 ? "done" : ""}><i className="driver-timeline-dot" />Order confirmed</div>
      <div className={currentStep >= 1 ? "done" : ""}><i className="driver-timeline-dot" />Ready for pickup</div>
      <div className={currentStep >= 2 ? "done" : currentStep === 1 ? "current" : ""}><i className="driver-timeline-dot" />Picked up</div>
      <div className={currentStep >= 3 ? "current" : ""}><i className="driver-timeline-dot" />On the way</div>
    </div>
    <div className="driver-items" aria-label="Items in this order">
      <strong>Order items</strong>
      {order.order_items.map((item, index) => {
        const options = optionSummary(item.options_snapshot ?? []);
        return <div key={`${item.name_snapshot}-${index}`}>{item.quantity} × {displayProductName(item.name_snapshot)}{options && <small>{options}</small>}</div>;
      })}
    </div>
    {order.isParcel && order.imageUrls?.length ? <div className="driver-parcel-photos" aria-label="Sender parcel photos">
      {order.imageUrls.map((url, index) => <Image key={url} src={url} alt={`Sender parcel photo ${index + 1}`} width={180} height={135} unoptimized />)}
    </div> : null}
    {order.isParcel && order.pickupImageUrls?.length ? <>
      <strong>Pickup condition evidence</strong>
      <div className="driver-parcel-photos" aria-label="Pickup condition evidence photos">
        {order.pickupImageUrls.map((url, index) => <Image key={url} src={url} alt={`Pickup condition evidence photo ${index + 1}`} width={180} height={135} unoptimized />)}
      </div>
    </> : null}
    {order.pickup && <section className="driver-destination driver-card">
      <div><span className="driver-chip driver-chip-green">Pickup</span><h3>{order.pickup.landmark_note ?? order.vendors?.business_name}</h3></div>
      <div className="driver-actions">{mapsUrl(order.pickup) && <a className="driver-circle-link" href={mapsUrl(order.pickup)!} aria-label="Navigate to pickup"><NavIcon /></a>}
        {order.vendors?.whatsapp_e164 && <a className="driver-circle-link" href={`https://wa.me/${order.vendors.whatsapp_e164.replace(/\D/g, "")}`} aria-label="Message vendor"><ChatIcon /></a>}
        {order.isParcel && order.pickup.contact_phone_e164 && <a className="driver-circle-link" href={`tel:${order.pickup.contact_phone_e164}`} aria-label="Call sender"><PhoneIcon /></a>}</div>
    </section>}
    {order.status === "ready" && order.pickupPin && <div className="driver-code-box">
      <label>Pickup code · show this to the vendor</label><div className="driver-pickup-code">{order.pickupPin.slice(0, 3)} {order.pickupPin.slice(3)}</div>
    </div>}
    {order.dropoff && <section className="driver-destination driver-card">
      <div><span className="driver-chip driver-chip-orange">Drop-off</span><h3>{order.dropoff.contact_name ?? "Customer"}</h3><p>{order.dropoff.delivery_landmark}</p>
        {order.dropoff.delivery_note && <p>{order.dropoff.delivery_note}</p>}
        {!order.demoDeliveryPin && order.dropoff.contact_phone_e164 && <a className="driver-contact-link" href={`tel:${order.dropoff.contact_phone_e164}`}>Call customer</a>}
      </div>
      <div className="driver-actions">{mapsUrl(order.dropoff) && <a className="driver-circle-link" href={mapsUrl(order.dropoff)!} aria-label="Navigate to customer"><NavIcon /></a>}
        {!order.demoDeliveryPin && order.dropoff.contact_phone_e164 && <a className="driver-circle-link" href={`tel:${order.dropoff.contact_phone_e164}`} aria-label="Call customer"><PhoneIcon /></a>}</div>
    </section>}
    {order.dropoff && (order.isParcel && mapsUrl(order.dropoff)
      ? <a className="driver-button driver-button-green driver-action-button" href={mapsUrl(order.dropoff)!} target="_blank" rel="noopener">Navigate in Google Maps</a>
      : order.dropoff.lat !== null && order.dropoff.lat !== undefined && order.dropoff.lng !== null && order.dropoff.lng !== undefined
        ? <button type="button" className="driver-button driver-button-green driver-action-button" onClick={() => openGoogleMapsNavigation(order.dropoff!.lat!, order.dropoff!.lng!)}>
          Navigate in Google Maps
        </button>
        : null)}
    {order.status === "preparing" && <p className="driver-sub driver-preparing">The vendor is preparing the order. The pickup code appears when it is ready.</p>}
    {order.isParcel && order.status === "ready" && order.payer === "sender" && order.payment_status !== "paid" && <button type="button" className="driver-button driver-button-green driver-action-button" aria-busy={busy} disabled={busy} onClick={() => void act(order.payment_option === "card_delivery" ? "collect_card" : "collect_cash")}>{busy ? "Recording…" : order.payment_option === "card_delivery" ? "Confirm card payment collected" : "Confirm cash fare collected"}</button>}
    {order.status === "ready" && (!order.isParcel || order.payer !== "sender" || order.payment_status === "paid") && <button type="button" className="driver-button driver-button-green driver-action-button" aria-busy={busy} disabled={busy} onClick={() => order.isParcel ? setKeypadOpen(true) : void act("picked_up")}>{busy ? "Updating…" : order.isParcel ? "Confirm pickup with PIN" : "Picked up"}</button>}
    {order.isParcel && order.status === "picked_up" && <p className="driver-notice" role="status">Tap “On my way” when you leave for the recipient.</p>}
    {order.isParcel && order.status === "out_for_delivery" && !order.driver_arrived_at && <p className="driver-notice" role="status">Tap “I’m outside” when you reach the drop-off address.</p>}
    {order.status === "picked_up" && <button type="button" className="driver-button driver-button-green driver-action-button" aria-busy={busy} disabled={busy} onClick={() => void act("on_the_way")}>{busy ? "Updating…" : "On my way"}</button>}
    {order.status === "out_for_delivery" && !order.driver_arrived_at && <button type="button" className="driver-button driver-button-green driver-action-button" aria-busy={busy} disabled={busy} onClick={() => void act("driver_outside")}>{busy ? "Updating…" : "I'm outside"}</button>}
    {order.isParcel && order.status === "out_for_delivery" && order.payer === "recipient" && order.payment_status !== "paid" && <button type="button" className="driver-button driver-button-green driver-action-button" aria-busy={busy} disabled={busy} onClick={() => void act(order.payment_option === "card_delivery" ? "collect_card" : "collect_cash")}>{busy ? "Recording…" : order.payment_option === "card_delivery" ? "Confirm card payment collected" : "Confirm cash fare collected"}</button>}
    {order.status === "out_for_delivery" && ["cash_delivery", "card_delivery"].includes(order.payment_option) && order.payment_status !== "paid" && <div className="driver-actions">
      {order.payment_option === "cash_delivery"
        ? <button type="button" className="driver-button driver-button-green" aria-busy={busy} disabled={busy} onClick={() => void collectCashPayment()}>{busy ? "Recording…" : "Payment collected"}</button>
        : <button type="button" className="driver-button driver-button-green" disabled={busy} onClick={() => void confirmPayment("paid")}>Confirm payment</button>}
      <button type="button" className="driver-button" disabled={busy} onClick={() => void confirmPayment("not_collected")}>Payment not collected</button>
    </div>}
    {order.status === "out_for_delivery" && (order.payment_status === "paid" || !["cash_delivery", "card_delivery"].includes(order.payment_option)) && (!order.isParcel || order.payment_status === "paid") && <button type="button" className="driver-button driver-action-button" onClick={() => setKeypadOpen(true)}>Mark delivered</button>}
    <Link className="driver-order-help" href={order.isParcel ? `/driver/help/new?parcelId=${order.parcelId}` : `/driver/help/new?orderId=${order.id}`}>Report a problem</Link>
    {error && <p role="alert" className="driver-notice driver-notice-error">{error}</p>}
    {keypadOpen && <div className="driver-overlay" role="dialog" aria-modal="true" aria-labelledby={`delivery-code-title-${order.id}`}>
      <section className="driver-sheet">
        {pickupEvidenceOpen ? <>
          <h2 id={`delivery-code-title-${order.id}`}>Photograph parcel at pickup</h2>
          <p>Take at least one clear photo for dispute protection before confirming collection.</p>
          <div className="driver-actions">
            <button type="button" className="driver-button driver-button-green" disabled={busy || pickupPhotos.length >= 5} onClick={() => cameraInput.current?.click()}>Take photo</button>
            <button type="button" className="driver-button" disabled={busy || pickupPhotos.length >= 5} onClick={() => galleryInput.current?.click()}>Upload photos</button>
          </div>
          <input ref={cameraInput} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" hidden onChange={(event) => { addPickupPhotos(event.currentTarget.files); event.currentTarget.value = ""; }} />
          <input ref={galleryInput} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(event) => { addPickupPhotos(event.currentTarget.files); event.currentTarget.value = ""; }} />
          {pickupPhotos.length > 0 && <div className="driver-parcel-photos" aria-label="Pickup evidence photos to upload">
            {pickupPhotoPreviews.map((url, index) => <div key={pickupPhotos[index]?.id ?? index}>
              <Image src={url} alt={`Pickup evidence photo ${index + 1}`} width={180} height={135} unoptimized />
              <small>{pickupPhotos[index]?.uploadStatus === "uploaded" ? "Uploaded" : pickupPhotos[index]?.uploadStatus === "failed" ? "Upload failed" : <Loader size={20} label="Uploading…" />}</small>
              <button type="button" className="driver-button driver-button-small" disabled={busy} onClick={() => {
                const photo = pickupPhotos[index];
                if (!photo) return;
                pickupPhotoUploads.current.delete(photo.id);
                setPickupPhotos((current) => current.filter((item) => item.id !== photo.id));
              }}>Remove</button>
            </div>)}
          </div>}
          {error && <p role="alert" className="driver-code-error">{error}</p>}
          <button type="button" className="driver-button driver-button-green driver-action-button" aria-busy={busy} disabled={busy || pickupPhotos.length === 0} onClick={() => void act("picked_up", pin)}>{busy ? "Uploading and confirming…" : "Confirm pickup"}</button>
          <button type="button" className="driver-button driver-button-light driver-action-button" disabled={busy} onClick={() => { setPickupEvidenceOpen(false); setError(""); }}>Back to pickup code</button>
        </> : <>
          <h2 id={`delivery-code-title-${order.id}`}>{order.isParcel && order.status === "ready" ? "Confirm parcel pickup" : "Confirm delivery"}</h2>
          <p>{order.isParcel && order.status === "ready" ? "Ask the sender for the six-digit pickup PIN." : "Ask the customer or recipient for their six-digit delivery code."}</p>
          <div className={`driver-code ${error ? "error" : ""}`}>
            {pinDigits.map((digit, index) => <input
              key={index}
              ref={(element) => { pinInputs.current[index] = element; }}
              aria-label={`Delivery code digit ${index + 1} of 6`}
              aria-invalid={Boolean(error)}
              inputMode="numeric"
              autoComplete={index === 0 ? "one-time-code" : "off"}
              maxLength={index === 0 ? 6 : 1}
              pattern="[0-9]*"
              value={digit}
              onChange={(event) => updatePinDigit(index, event.target.value)}
              onPaste={(event) => pastePin(event, index)}
              onKeyDown={(event) => navigatePin(event, index)}
            />)}
          </div>
          {error && <p role="alert" className="driver-code-error">{error}</p>}
          <button type="button" className="driver-button driver-button-green driver-action-button" aria-busy={busy} disabled={busy || pinDigits.some((digit) => !digit)} onClick={() => {
            if (order.isParcel && order.status === "ready") {
              setError("");
              setPickupEvidenceOpen(true);
            } else {
              void act("delivered", pin);
            }
          }}>{busy ? "Confirming…" : order.isParcel && order.status === "ready" ? "Continue to pickup photos" : "Confirm delivery"}</button>
          <button type="button" className="driver-button driver-button-light driver-action-button" onClick={() => { setKeypadOpen(false); setPickupEvidenceOpen(false); setPinDigits(["", "", "", "", "", ""]); setError(""); }}>Cancel</button>
        </>}
      </section>
    </div>}
  </article>;
}

function BikeIcon() {
  return <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="5.5" cy="17" r="3"/><circle cx="18.5" cy="17" r="3"/><path d="m5.5 17 4-8h5l4 8M9.5 9 8 6H5m8 3-1.5 8"/></svg>;
}
function NavIcon() {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m3 11 18-8-8 18-2-8z"/></svg>;
}
function ChatIcon() {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/></svg>;
}
function PhoneIcon() {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/></svg>;
}
