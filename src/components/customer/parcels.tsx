"use client";

import Link from "next/link";
import Image from "next/image";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CustomerHeader } from "./customer-header";
import { Loader } from "@/components/ui/loader";
import { ensureCustomerSession, requireSavedCustomerSession } from "@/lib/customer-session";
import { PARCEL_SERVICE_FEE_CENTS, PARCEL_SIZES, type ParcelSize, parcelQuote } from "@/lib/parcel-pricing";
import { parcelStatusLabel, parcelTrackingMessage } from "@/lib/parcel-notifications";
import { uploadParcelImage } from "@/lib/parcel-images";
import { e164ToWaDigits, normalizePhone } from "@/lib/phone";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { TomTomMapCanvas } from "@/components/maps/tomtom-map-canvas";
import { isTomTomAvailable, route as tomTomRoute, type MapBounds, type MapPoint, type TomTomMapHandle } from "@/lib/maps/tomtom";
import { OpenStreetMapCanvas } from "@/components/maps/openstreetmap-canvas";
import { usePolling } from "@/lib/polling/usePolling";
import { useRealtimeRow } from "@/lib/realtime/useRealtimeRow";
import { DEFAULT_DRIVER_TIP_RAND, wholeRandTipCents, type DriverTipSelection } from "@/lib/driver-tips";
import { DriverTipSelector } from "./driver-tip-selector";

const DeliveryLocationPicker = dynamic(() => import("@/components/DeliveryLocationPicker"), { ssr: false });
const PARCEL_TRACKING_REFRESH_MS = 3_000;

type Parcel = {
  id: string;
  service_number?: string | null;
  status: string;
  parcel_size: "small" | "medium" | "large";
  description: string;
  pickup_address: string;
  pickup_landmark: string | null;
  dropoff_address: string;
  dropoff_landmark: string | null;
  sender_name?: string;
  sender_phone_e164?: string;
  recipient_name: string;
  recipient_phone_e164?: string;
  payer: "sender" | "recipient";
  payment_option?: string;
  payment_status?: string;
  payment_received_method?: string | null;
  payment_collected_at?: string | null;
  parcel_price_cents?: number;
  service_fee_cents?: number;
  tip_amount?: number;
  fare_cents: number;
  cash_collected_at?: string | null;
  driver_arrived_at?: string | null;
  requested_at: string;
  assigned_at?: string | null;
  picked_up_at?: string | null;
  out_for_delivery_at?: string | null;
  delivered_at?: string | null;
  pickup_lat?: number | null;
  pickup_lng?: number | null;
  dropoff_lat?: number | null;
  dropoff_lng?: number | null;
  driver_location?: { lat: number; lng: number; last_seen_at: string } | null;
  tracking_url?: string;
  image_urls?: string[];
  pickup_image_urls?: string[];
  /** Optional. If GET /api/parcels returns pins, the "My parcels" cards show the handover code strip. */
  pins?: ParcelPins | null;
};
type PaymentOption = "apple_pay" | "google_pay" | "card" | "saved_card" | "pay_online" | "cash_delivery";
type SavedCard = { id: string; brand: string | null; last4: string; exp_month: string | null; exp_year: string | null; nickname: string; is_default: boolean };
type ParcelPoint = { lat: number; lng: number };
type ParcelLocation = { formattedAddress: string; landmarkNote: string; lat: number; lng: number; accuracy: number | null };
type ParcelPins = { pickupPin: string | null; dropoffPin: string | null };
type ParcelPhoto = { id: string; file: File; uploadStatus: "uploading" | "uploaded" | "failed" };

/* "R30" for whole rands, "R30.50" otherwise (matches the design). */
const money = (cents: number) => {
  const value = cents / 100;
  return `R${Number.isInteger(value) ? value : value.toFixed(2)}`;
};
const whatsappDigits = (phone?: string | null) => {
  const normalized = phone ? normalizePhone(phone) : null;
  return normalized ? e164ToWaDigits(normalized) : null;
};

function parcelStage(status: string) {
  const stages = ["requested", "assigned", "picked_up", "out_for_delivery", "delivered"];
  return Math.max(1, stages.indexOf(status) + 1);
}

function parcelStepLine(parcel: Parcel) {
  if (parcel.status === "cancelled") return "Delivery cancelled";
  if (parcel.status === "delivered") return `Delivered · ${new Date(parcel.delivered_at ?? parcel.requested_at).toLocaleString("en-ZA")}`;
  const copy = parcel.status === "requested" ? "Looking for a rider nearby"
    : parcel.status === "assigned" ? "Rider is heading to pick up"
      : parcel.status === "picked_up" ? "On the way to drop-off"
        : parcel.driver_arrived_at ? "Rider is outside" : "On the way to drop-off";
  return `Step ${parcelStage(parcel.status)} of 5 · ${copy}`;
}

function paymentNote(option: PaymentOption, wallet: string) {
  switch (option) {
    case "cash_delivery": return "Pay the full amount in cash to the rider. You choose who pays below.";
    case "card":
    case "saved_card": return "You pay by card in the app when you request the rider.";
    case "pay_online": return "You choose an online payment method securely when you request the rider.";
    default: return `You pay with ${wallet} when you request the rider.`;
  }
}

function ParcelProgress({ status, driverArrivedAt, large }: { status: string; driverArrivedAt?: string | null; large?: boolean }) {
  const n = status === "cancelled" ? 0 : parcelStage(status);
  return <div className={`fp-prog${large ? " is-lg" : ""}`} role="img" aria-label={`Parcel progress: ${parcelStatusLabel(status, driverArrivedAt)}`}>
    {Array.from({ length: 5 }, (_, i) => <i key={i} className={n === 5 || i < n - 1 ? "d" : i === n - 1 ? "n" : ""} />)}
  </div>;
}

type ParcelRouteMapData = {
  pickup_lat?: number | null;
  pickup_lng?: number | null;
  dropoff_lat?: number | null;
  dropoff_lng?: number | null;
  driver_location?: { lat: number; lng: number; last_seen_at: string } | null;
};

function ParcelRouteMap({ parcel }: { parcel: ParcelRouteMapData }) {
  const pickup = useMemo(() => parcel.pickup_lat != null && parcel.pickup_lng != null
    ? { lat: parcel.pickup_lat, lng: parcel.pickup_lng }
    : null, [parcel.pickup_lat, parcel.pickup_lng]);
  const dropoff = useMemo(() => parcel.dropoff_lat != null && parcel.dropoff_lng != null
    ? { lat: parcel.dropoff_lat, lng: parcel.dropoff_lng }
    : null, [parcel.dropoff_lat, parcel.dropoff_lng]);
  const driver = useMemo(() => parcel.driver_location
    ? { lat: parcel.driver_location.lat, lng: parcel.driver_location.lng }
    : null, [parcel.driver_location]);
  const center = pickup ?? dropoff ?? { lat: -24.305, lng: 29.465 };
  const markerCleanup = useRef<Array<() => void>>([]);

  const renderMap = useCallback((map: TomTomMapHandle) => {
    markerCleanup.current.forEach((cleanup) => cleanup());
    markerCleanup.current = [];
    if (pickup) markerCleanup.current.push(map.addMarker(pickup, "P", "Pick-up point"));
    if (dropoff) markerCleanup.current.push(map.addMarker(dropoff, "D", "Drop-off point"));
    if (driver) markerCleanup.current.push(map.addMarker(driver, "R", "Live rider location"));

    const points = [pickup, dropoff, driver].filter((point): point is MapPoint => Boolean(point));
    if (points.length >= 2) {
      const bounds: MapBounds = {
        west: Math.min(...points.map((point) => point.lng)),
        east: Math.max(...points.map((point) => point.lng)),
        south: Math.min(...points.map((point) => point.lat)),
        north: Math.max(...points.map((point) => point.lat)),
      };
      map.fitBounds(bounds);
    } else if (pickup) {
      map.setCenter(pickup, 15);
    }
    if (pickup && dropoff) {
      void tomTomRoute(pickup, dropoff).then((result) => map.setRoute(result?.coordinates ?? null));
    }
  }, [pickup, dropoff, driver]);

  useEffect(() => () => {
    markerCleanup.current.forEach((cleanup) => cleanup());
    markerCleanup.current = [];
  }, []);

  if (isTomTomAvailable()) {
    return <TomTomMapCanvas
      className="fp-map"
      center={center}
      zoom={14}
      style="streetLight"
      interactive
      onReady={renderMap}
      onError={(message) => console.error("Parcel tracking map failed.", message)}
    />;
  }
  return <OpenStreetMapCanvas className="fp-map" center={center} zoom={14} />;
}

function ParcelSizeIcon({ size }: { size: ParcelSize }) {
  if (size === "small") return <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="8" width="14" height="11" rx="2" /><path d="M9 8V6a3 3 0 0 1 6 0v2" /></svg>;
  if (size === "medium") return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m21 8-9-5-9 5 9 5 9-5Z" /><path d="M3 8v8l9 5 9-5V8" /></svg>;
  return <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="18" height="14" rx="2" /><path d="M3 11h18M10 6v5" /></svg>;
}

function PayIcon({ option }: { option: PaymentOption }) {
  if (option === "cash_delivery") return <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="6" width="19" height="12" rx="2" /><circle cx="12" cy="12" r="2.8" /></svg>;
  if (option === "pay_online") return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 10l9-6 9 6M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18" /></svg>;
  if (option === "apple_pay" || option === "google_pay") return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8V7a2 2 0 0 1 2-2h11v3" /><rect x="3" y="8" width="18" height="12" rx="2" /><circle cx="16" cy="14" r="1.3" /></svg>;
  return <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="5" width="19" height="14" rx="2" /><path d="M2.5 10h19M6 15h4" /></svg>;
}

export function ParcelRequest() {
  const [size, setSize] = useState<ParcelSize>("small");
  const [pickupAddress, setPickupAddress] = useState("");
  const [pickupLandmark, setPickupLandmark] = useState("");
  const [pickupPoint, setPickupPoint] = useState<ParcelPoint | null>(null);
  const [senderName, setSenderName] = useState("");
  const [senderPhone, setSenderPhone] = useState("");
  const [dropoffAddress, setDropoffAddress] = useState("");
  const [dropoffLandmark, setDropoffLandmark] = useState("");
  const [dropoffPoint, setDropoffPoint] = useState<ParcelPoint | null>(null);
  const [recipientName, setRecipientName] = useState("");
  const [recipientPhone, setRecipientPhone] = useState("");
  const [description, setDescription] = useState("");
  const [payer, setPayer] = useState<"sender" | "recipient">("sender");
  const [paymentOption, setPaymentOption] = useState<PaymentOption>("card");
  const [tipSelection, setTipSelection] = useState<DriverTipSelection>({
    amountCents: wholeRandTipCents(DEFAULT_DRIVER_TIP_RAND),
    custom: false,
  });
  const [tipValid, setTipValid] = useState(true);
  const [savedCards, setSavedCards] = useState<SavedCard[]>([]);
  const [savedPaymentMethodId, setSavedPaymentMethodId] = useState("");
  const [saveCard, setSaveCard] = useState(false);
  const [cardNickname, setCardNickname] = useState("");
  const [email, setEmail] = useState("");
  const [images, setImages] = useState<ParcelPhoto[]>([]);
  const [imagePreviews, setImagePreviews] = useState<string[]>([]);
  const imageUploads = useRef(new Map<string, Promise<string>>());
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const [mapTarget, setMapTarget] = useState<"pickup" | "dropoff" | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [whatsappUpdatesEnabled, setWhatsappUpdatesEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<{ id: string; pickupPin: string; trackingUrl: string; notificationWarning?: string } | null>(null);
  const walletOption: "apple_pay" | "google_pay" = typeof navigator !== "undefined" && /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent) && /Safari/.test(navigator.userAgent)
    ? "apple_pay"
    : "google_pay";
  const walletName = walletOption === "apple_pay" ? "Apple Pay" : "Google Pay";
  const onlinePayment = paymentOption !== "cash_delivery";
  const uploadingImages = images.filter((image) => image.uploadStatus === "uploading").length;
  const failedImages = images.filter((image) => image.uploadStatus === "failed").length;
  const createdRecipientDigits = whatsappDigits(recipientPhone);
  const createdShareText = created
    ? `Fetcha parcel #${created.id.slice(0, 8).toUpperCase()} is finding a driver. The delivery PIN will be sent after pickup is confirmed. Track progress: ${created.trackingUrl}`
    : "";
  const createdShareUrl = created && createdRecipientDigits
    ? `https://wa.me/${createdRecipientDigits}?text=${encodeURIComponent(createdShareText)}`
    : null;
  const quote = parcelQuote(size);
  const payableTotalCents = quote.totalCents + tipSelection.amountCents;

  useEffect(() => {
    try {
      const selected = JSON.parse(localStorage.getItem("freshamade-location") ?? "null") as { label?: string } | null;
      if (selected?.label && !/^(current location|near you|add address)$/i.test(selected.label)) setPickupAddress(selected.label);
    } catch { /* Optional saved address. */ }
  }, []);

  useEffect(() => {
    const previews = images.map(({ file }) => URL.createObjectURL(file));
    setImagePreviews(previews);
    return () => previews.forEach((url) => URL.revokeObjectURL(url));
  }, [images]);

  useEffect(() => {
    let active = true;
    void (async () => {
      const { data: auth, error: authError } = await supabaseBrowser().auth.getUser();
      if (authError) throw authError;
      if (active) setEmail(auth.user?.email ?? "");
      if (!auth.user || auth.user.is_anonymous) return;
      const response = await fetch("/api/account/payments", { cache: "no-store" });
      const body = await response.json() as { paymentMethods?: SavedCard[]; error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not load saved cards.");
      if (active) {
        const cards = body.paymentMethods ?? [];
        setSavedCards(cards);
        setSavedPaymentMethodId(cards.find((card) => card.is_default)?.id ?? cards[0]?.id ?? "");
      }
    })().catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : "Could not load payment options.");
    });
    return () => { active = false; };
  }, []);

  function uploadPhoto(photo: ParcelPhoto) {
    const pending = imageUploads.current.get(photo.id);
    if (pending) return pending;
    setImages((current) => current.map((image) => image.id === photo.id ? { ...image, uploadStatus: "uploading" } : image));
    const upload = uploadParcelImage(photo.file, "/api/parcels/images/upload-url").then((path) => {
      setImages((current) => current.map((image) => image.id === photo.id ? { ...image, uploadStatus: "uploaded" } : image));
      return path;
    }).catch((reason: unknown) => {
      imageUploads.current.delete(photo.id);
      setImages((current) => current.map((image) => image.id === photo.id ? { ...image, uploadStatus: "failed" } : image));
      throw reason;
    });
    imageUploads.current.set(photo.id, upload);
    return upload;
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (!pickupPoint || !dropoffPoint) {
        setMapTarget(pickupPoint ? "dropoff" : "pickup");
        throw new Error("Pin both the pickup and drop-off locations on the map.");
      }
      await requireSavedCustomerSession();
      const imagePaths = await Promise.all(images.map(uploadPhoto));
      setError("");
      const response = await fetch("/api/parcels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          parcelSize: size, description, pickupAddress, pickupLandmark, senderName, senderPhone,
          pickupLat: pickupPoint?.lat, pickupLng: pickupPoint?.lng,
          dropoffAddress, dropoffLandmark, dropoffLat: dropoffPoint?.lat, dropoffLng: dropoffPoint?.lng,
          recipientName, recipientPhone, payer, whatsappUpdatesEnabled, paymentOption,
          tipAmount: tipSelection.amountCents / 100,
          ...(paymentOption === "saved_card" ? { savedPaymentMethodId } : {}),
          saveCard: paymentOption === "card" && saveCard,
          cardNickname: paymentOption === "card" ? cardNickname : undefined,
          ...(onlinePayment && email ? { email } : {}),
          imagePaths,
        }),
      });
      const body = await response.json() as { parcel?: Parcel; pickupPin?: string; trackingUrl?: string; redirectUrl?: string; paymentPending?: boolean; notificationWarning?: string; error?: string };
      if (!response.ok || !body.parcel || !body.trackingUrl) throw new Error(body.error ?? "Could not request a parcel delivery.");
      if (body.redirectUrl) {
        window.location.assign(body.redirectUrl);
        return;
      }
      if (body.paymentPending) {
        window.location.assign(`/parcels/${body.parcel.id}?payment=pending`);
        return;
      }
      if (!body.pickupPin) throw new Error("The parcel was created, but its pickup PIN could not be loaded. Open parcel tracking to continue.");
      setCreated({ id: body.parcel.id, pickupPin: body.pickupPin, trackingUrl: body.trackingUrl, notificationWarning: body.notificationWarning });
      if (body.notificationWarning) {
        setError(body.notificationWarning);
        setBusy(false);
        return;
      }
      window.location.assign(`/parcels/${body.parcel.id}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not request a parcel delivery.");
      setBusy(false);
    }
  }

  const mapIcon = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s7-6.2 7-11a7 7 0 10-14 0c0 4.8 7 11 7 11z" /><circle cx="12" cy="10" r="2.5" /></svg>;

  return <div className="customer-app cm-home cm-parcel-page cm-parcel-send-page">
    <main className="cm-page">
      <div className="fp">
        <div className="fp-head">
          <h1>Send a parcel</h1>
          <Link className="fp-link" href="/parcels/history">My deliveries</Link>
        </div>

        {created && <section className="fp-created" role="status">
          <h2>Driver requested</h2>
          <p>Keep this pickup PIN for the driver. The delivery PIN will be sent after pickup is confirmed.</p>
          <div className="fp-codes"><div className="fp-code"><small>Pick-up code</small><b>{created.pickupPin}</b></div></div>
          {created.notificationWarning && <p>{created.notificationWarning}</p>}
          {createdShareUrl && <a className="fp-btn ghost full fp-mt" href={createdShareUrl} target="_blank" rel="noopener noreferrer">Share tracking with recipient on WhatsApp</a>}
          <Link className="fp-btn full fp-mt" href={`/parcels/${created.id}`}>Track parcel</Link>
        </section>}

        <form onSubmit={(event) => void submit(event)}>
          {/* ROUTE */}
          <section className="fp-route" aria-label="Delivery route">
            <div className="fp-stop">
              <span className="fp-dot" aria-hidden="true" /><span className="fp-stem" aria-hidden="true" />
              <div className="fp-addr">
                <label className="fp-field" style={{ flex: 1 }}><small>Pick-up address</small>
                  <input required minLength={5} maxLength={240} autoComplete="street-address" value={pickupAddress} onChange={(event) => setPickupAddress(event.target.value)} placeholder="Street, section and landmark" />
                </label>
                <button type="button" className="fp-mapbtn" onClick={() => setMapTarget("pickup")} aria-label="Choose pick-up on map">{mapIcon}Map</button>
              </div>
              <label className="fp-field fp-row"><small>Landmark (optional)</small><input maxLength={160} value={pickupLandmark} onChange={(event) => setPickupLandmark(event.target.value)} placeholder="Gate, shop or nearby landmark" /></label>
              <div className="fp-two">
                <label className="fp-field fp-row"><small>Your name</small><input required minLength={2} maxLength={100} autoComplete="name" value={senderName} onChange={(event) => setSenderName(event.target.value)} placeholder="Full name" /></label>
                <label className="fp-field fp-row"><small>WhatsApp number</small><input required type="tel" inputMode="tel" autoComplete="tel" value={senderPhone} onChange={(event) => setSenderPhone(event.target.value)} placeholder="082 123 4567" /></label>
              </div>
            </div>
            <div className="fp-stop is-to">
              <span className="fp-dot" aria-hidden="true" />
              <div className="fp-addr">
                <label className="fp-field" style={{ flex: 1 }}><small>Drop-off address</small>
                  <input required minLength={5} maxLength={240} autoComplete="street-address" value={dropoffAddress} onChange={(event) => setDropoffAddress(event.target.value)} placeholder="Street, section and landmark" />
                </label>
                <button type="button" className="fp-mapbtn" onClick={() => setMapTarget("dropoff")} aria-label="Choose drop-off on map">{mapIcon}Map</button>
              </div>
              <label className="fp-field fp-row"><small>Landmark (optional)</small><input maxLength={160} value={dropoffLandmark} onChange={(event) => setDropoffLandmark(event.target.value)} placeholder="Gate, shop or nearby landmark" /></label>
              <div className="fp-two">
                <label className="fp-field fp-row"><small>Receiver name</small><input required minLength={2} maxLength={100} autoComplete="name" value={recipientName} onChange={(event) => setRecipientName(event.target.value)} placeholder="Full name" /></label>
                <label className="fp-field fp-row"><small>Receiver number</small><input required type="tel" inputMode="tel" autoComplete="tel" value={recipientPhone} onChange={(event) => setRecipientPhone(event.target.value)} placeholder="081 234 5678" /></label>
              </div>
              <label className="fp-check is-wa"><input type="checkbox" checked={whatsappUpdatesEnabled} onChange={(event) => setWhatsappUpdatesEnabled(event.target.checked)} /><span>Send WhatsApp status updates to both numbers. I confirm the recipient agreed to receive them.</span></label>
            </div>
          </section>

          {/* SIZE */}
          <h2 className="fp-first">Parcel size</h2>
          <div role="radiogroup" aria-label="Parcel size">
            {(Object.keys(PARCEL_SIZES) as ParcelSize[]).map((option) => {
              const on = size === option;
              return <button type="button" key={option} role="radio" aria-checked={on} className={`fp-opt${on ? " is-on" : ""}`} onClick={() => setSize(option)}>
                <span className="fp-ic"><ParcelSizeIcon size={option} /></span>
                <span className="fp-tx"><b>{PARCEL_SIZES[option].label}</b><span>{PARCEL_SIZES[option].description} · up to {PARCEL_SIZES[option].maxWeightKg} kg</span></span>
                <span className="fp-pr">{money(PARCEL_SIZES[option].priceCents)}</span>
              </button>;
            })}
          </div>

          {/* CONTENTS */}
          <h2>What is inside?</h2>
          <label className="fp-field fp-plain"><input required minLength={3} maxLength={240} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="e.g. Documents, clothing, small box" /></label>
          <div className="fp-note">The parcel must fit the size and weight you choose.</div>

          {/* PHOTOS */}
          <h2>Parcel photos<span className="fp-opt-l">Optional · up to 5</span></h2>
          <div className="fp-photos">
            {imagePreviews.map((url, index) => {
              const photo = images[index];
              return photo ? <div className="fp-ph" key={photo.id}>
                <Image src={url} alt={`Parcel photo ${index + 1}`} fill unoptimized className="fp-ph-img" />
                {photo.uploadStatus === "failed" && <button type="button" className="fp-ph-retry" onClick={() => {
                  void uploadPhoto(photo).catch((reason: unknown) => {
                    setError(reason instanceof Error ? reason.message : "Could not retry the parcel photo.");
                  });
                }}>Retry</button>}
                <button type="button" aria-label={`Remove parcel photo ${index + 1}`} onClick={() => {
                  imageUploads.current.delete(photo.id);
                  setImages((current) => current.filter((image) => image.id !== photo.id));
                }}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
                </button>
              </div> : null;
            })}
            {images.length < 5 && <button type="button" className="fp-add" onClick={() => photoInputRef.current?.click()}>
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#111" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>
              <span>Add photo</span><small>{images.length}/5</small>
            </button>}
          </div>
          <input ref={photoInputRef} hidden type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(event) => {
            const selected = Array.from(event.currentTarget.files ?? []);
            event.currentTarget.value = "";
            if (images.length + selected.length > 5) {
              setError("Choose no more than five parcel photos.");
              return;
            }
            if (selected.some((file) => !["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024)) {
              setError("Each photo must be JPEG, PNG or WebP and no larger than 5 MB.");
              return;
            }
            setError("");
            const photos = selected.map((file) => ({ id: crypto.randomUUID(), file, uploadStatus: "uploading" as const }));
            setImages((current) => [...current, ...photos]);
            for (const photo of photos) {
              void uploadPhoto(photo).catch((reason: unknown) => {
                setError(reason instanceof Error ? reason.message : "Could not upload a parcel photo.");
              });
            }
          }} />
          <p className="fp-help" aria-live="polite">{images.length === 0
            ? "Photos help the rider check the parcel at pick-up."
            : uploadingImages
              ? `Uploading ${uploadingImages} of ${images.length} photos in the background…`
              : failedImages
                ? `${failedImages} photo upload${failedImages === 1 ? "" : "s"} failed. Use Retry below each photo, then request the rider.`
                : `${images.length} photo${images.length === 1 ? "" : "s"} uploaded and ready.`}</p>

          {/* PAYMENT + CONFIRMATION */}
          <div className="fp-paycard">
            <DriverTipSelector value={tipSelection} onChange={setTipSelection} onValidityChange={setTipValid} />
            <div className="fp-fare-summary" aria-label="Parcel total breakdown">
              <div><span>Parcel fare</span><span>{money(quote.parcelPriceCents)}</span></div>
              <div><span>Service fee</span><span>{money(quote.serviceFeeCents)}</span></div>
              <div><span>Driver tip</span><span>{money(tipSelection.amountCents)}</span></div>
              <div className="is-total"><span>Total to pay</span><strong>{money(payableTotalCents)}</strong></div>
            </div>
            <h2>Payment method</h2>
            <div role="radiogroup" aria-label="Parcel payment method">
              {[walletOption, "card", "pay_online", "cash_delivery"].map((option) => {
                const value = option as PaymentOption;
                const title = value === "apple_pay" ? "Apple Pay" : value === "google_pay" ? "Google Pay" : value === "pay_online" ? "Pay online" : value === "cash_delivery" ? "Cash to driver" : "Credit or debit card";
                const on = value === "card" ? paymentOption === "card" || paymentOption === "saved_card" : paymentOption === value;
                const sub = value === "cash_delivery" ? "Pay cash to the driver at pickup or drop-off." : value === "pay_online" ? "Choose an online payment method securely." : "Pay securely through Paystack.";
                return <button type="button" key={value} role="radio" aria-checked={on} onClick={() => setPaymentOption(value)} className={`fp-opt${on ? " is-on" : ""}`}>
                  <span className="fp-ic"><PayIcon option={value} /></span>
                  <span className="fp-tx"><b>{title}</b><span>{sub}</span></span>
                </button>;
              })}
              {savedCards.map((card) => {
                const on = paymentOption === "saved_card" && savedPaymentMethodId === card.id;
                return <button type="button" key={card.id} role="radio" aria-checked={on} className={`fp-opt${on ? " is-on" : ""}`} onClick={() => { setSavedPaymentMethodId(card.id); setPaymentOption("saved_card"); }}>
                  <span className="fp-ic"><PayIcon option="saved_card" /></span>
                  <span className="fp-tx"><b>{card.nickname} · •••• {card.last4}</b><span>{card.brand ?? "Card"}{card.exp_month && card.exp_year ? ` · Exp ${card.exp_month}/${card.exp_year}` : ""}</span></span>
                </button>;
              })}
            </div>

            {paymentOption === "card" && <div className="fp-subform">
              <label className="fp-field fp-plain"><small>Card nickname (optional)</small><input maxLength={40} value={cardNickname} onChange={(event) => setCardNickname(event.target.value)} placeholder="e.g. My FNB card" /></label>
              <label className="fp-check is-inline"><input type="checkbox" checked={saveCard} onChange={(event) => setSaveCard(event.target.checked)} /><span>Save this card for next time.</span></label>
            </div>}

            {onlinePayment && <label className="fp-field fp-plain fp-mt">
              <small>Email for your payment</small>
              <input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required={!email} placeholder="you@example.com" />
            </label>}

            {!onlinePayment && <div>
              <h2>Who pays the rider?</h2>
              <div className="fp-seg" role="radiogroup" aria-label="Who pays the rider">
                <button type="button" role="radio" aria-checked={payer === "sender"} className={payer === "sender" ? "is-on" : ""} onClick={() => setPayer("sender")}>I pay<small>Cash at pick-up</small></button>
                <button type="button" role="radio" aria-checked={payer === "recipient"} className={payer === "recipient" ? "is-on" : ""} onClick={() => setPayer("recipient")}>Receiver pays<small>Cash at drop-off</small></button>
              </div>
            </div>}

            <div className="fp-note">{paymentNote(paymentOption, walletName)}</div>

            <label className="fp-check fp-consent"><input type="checkbox" required checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} /><span>My parcel has no cash, weapons, drugs, alcohol, tobacco, hazardous items or live animals, and the details above are correct.</span></label>
          </div>

          {error && <p role="alert">{error}</p>}

          {/* STICKY REQUEST BAR */}
          <div className="fp-submit">
            <div className="fp-sum"><small>{PARCEL_SIZES[size].label} · includes {money(PARCEL_SERVICE_FEE_CENTS)} service fee and {money(tipSelection.amountCents)} tip</small><b>{money(payableTotalCents)}</b></div>
            <button className="fp-btn" type="submit" disabled={busy || !confirmed || !tipValid || Boolean(created) || uploadingImages > 0 || failedImages > 0}>{busy ? "Requesting rider…" : uploadingImages > 0 ? "Uploading photos…" : failedImages > 0 ? "Retry photos first" : "Request rider"}</button>
          </div>
        </form>
      </div>

      {mapTarget && <DeliveryLocationPicker
        initialPoint={mapTarget === "pickup" ? pickupPoint : dropoffPoint}
        initialLabel={mapTarget === "pickup" ? pickupAddress : dropoffAddress}
        initialLandmarkNote={mapTarget === "pickup" ? pickupLandmark : dropoffLandmark}
        onClose={() => setMapTarget(null)}
        onConfirm={(selection: ParcelLocation) => {
          if (mapTarget === "pickup") {
            setPickupPoint({ lat: selection.lat, lng: selection.lng });
            if (selection.formattedAddress) setPickupAddress(selection.formattedAddress);
            if (selection.landmarkNote) setPickupLandmark(selection.landmarkNote);
          } else {
            setDropoffPoint({ lat: selection.lat, lng: selection.lng });
            if (selection.formattedAddress) setDropoffAddress(selection.formattedAddress);
            if (selection.landmarkNote) setDropoffLandmark(selection.landmarkNote);
          }
          setMapTarget(null);
        }}
      />}
    </main>
  </div>;
}

export function ParcelHistory() {
  const [parcels, setParcels] = useState<Parcel[]>([]);
  const [tab, setTab] = useState<"live" | "past">("live");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [customerId, setCustomerId] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void ensureCustomerSession().then(async () => {
      const { data, error: sessionError } = await supabaseBrowser().auth.getSession();
      if (sessionError) throw sessionError;
      if (!data.session) throw new Error("Could not verify your customer session.");
      if (active) setCustomerId(data.session.user.id);
    }).catch((reason: unknown) => {
      if (!active) return;
      setError(reason instanceof Error ? reason.message : "Could not verify your customer session.");
      setLoading(false);
    });
    return () => { active = false; };
  }, []);
  const reload = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch("/api/parcels", { cache: "no-store", signal });
      const body = await response.json() as { parcels?: Parcel[]; error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not load parcels.");
      if (signal?.aborted) return;
      setParcels(body.parcels ?? []);
      setError("");
    } catch (reason) {
      if (signal?.aborted) return;
      setError(reason instanceof Error ? reason.message : "Could not load parcels.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);
  const refreshFromRealtime = useCallback(() => {
    void reload();
  }, [reload]);
  useRealtimeRow({
    table: "parcel_tracking_updates",
    filter: customerId ? `customer_id=eq.${customerId}` : undefined,
    onChange: refreshFromRealtime,
    enabled: Boolean(customerId),
  });
  usePolling(reload, PARCEL_TRACKING_REFRESH_MS, Boolean(customerId));

  const liveParcels = parcels.filter((parcel) => !["delivered", "cancelled"].includes(parcel.status));
  const pastParcels = parcels.filter((parcel) => ["delivered", "cancelled"].includes(parcel.status));
  const visibleParcels = tab === "live" ? liveParcels : pastParcels;

  return <div className="customer-app cm-home cm-parcel-page">
    <CustomerHeader />
    <main className="cm-page">
      <div className="fp">
        <div className="fp-head"><h1>My parcels</h1></div>
        <div className="fp-tabs" role="group" aria-label="Parcel delivery history">
          <button type="button" aria-pressed={tab === "live"} onClick={() => setTab("live")}>In progress{liveParcels.length ? ` · ${liveParcels.length}` : ""}</button>
          <button type="button" aria-pressed={tab === "past"} onClick={() => setTab("past")}>Past</button>
        </div>
        {loading ? <Loader size={48} label="Loading deliveries…" className="fm-loader--block" /> : error ? <p role="alert">{error}</p> : visibleParcels.length ? <div>
          {visibleParcels.map((parcel) => {
            const finished = parcel.status === "delivered" || parcel.status === "cancelled";
            const code = parcel.status === "assigned" && parcel.pins?.pickupPin
              ? { title: "Pick-up code", hint: "Give it to the rider at pick-up", value: parcel.pins.pickupPin }
              : (parcel.status === "picked_up" || parcel.status === "out_for_delivery") && parcel.pins?.dropoffPin
                ? { title: "Drop-off code", hint: "The receiver shows it to the rider", value: parcel.pins.dropoffPin }
                : null;
            return <Link href={`/parcels/${parcel.id}`} key={parcel.id} className="fp-pc">
              <div className="fp-pc1">
                <span className={`fp-pst${finished ? " ok" : ""}`}><i />{parcelStatusLabel(parcel.status, parcel.driver_arrived_at)}</span>
                <b className="fp-money">{money(parcel.fare_cents)}</b>
              </div>
              <ParcelProgress status={parcel.status} driverArrivedAt={parcel.driver_arrived_at} />
              <p className="fp-pstep">{parcel.service_number ?? `#${parcel.id.slice(0, 8).toUpperCase()}`} · {parcelStepLine(parcel)}</p>
              <div className="fp-proute"><span>{parcel.pickup_address}</span><span>{parcel.dropoff_address}</span></div>
              {code && <div className="fp-pcode">
                <span>{code.title}<small>{code.hint}</small></span>
                <span className="fp-dg">{[...code.value].map((digit, index) => <b key={index}>{digit}</b>)}</span>
              </div>}
            </Link>;
          })}
        </div> : <div className="fp-empty">{tab === "live" ? "No parcels on the way." : "No past parcels yet."}</div>}
        <Link className="fp-btn full fp-mt22" href="/parcels">Send a parcel</Link>
      </div>
    </main>
  </div>;
}

export function ParcelTracking({ id }: { id: string }) {
  const [parcel, setParcel] = useState<Parcel | null>(null);
  const [pins, setPins] = useState<ParcelPins | null>(null);
  const [error, setError] = useState("");
  const reload = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch(`/api/parcels/${id}`, { cache: "no-store", signal });
      const body = await response.json() as { parcel?: Parcel; pins?: ParcelPins; error?: string };
      if (!response.ok || !body.parcel) throw new Error(body.error ?? "Could not load this parcel.");
      if (signal?.aborted) return;
      setParcel(body.parcel);
      setPins(body.pins ?? null);
      setError("");
    } catch (reason) {
      if (signal?.aborted) return;
      setError(reason instanceof Error ? reason.message : "Could not load this parcel.");
    }
  }, [id]);
  const refreshFromRealtime = useCallback(() => {
    void reload();
  }, [reload]);
  useRealtimeRow({
    table: "parcel_tracking_updates",
    filter: `parcel_id=eq.${id}`,
    onChange: refreshFromRealtime,
  });
  usePolling(reload, PARCEL_TRACKING_REFRESH_MS);
  const recipientDigits = whatsappDigits(parcel?.recipient_phone_e164);
  const shareText = parcel ? [
    `Fetcha parcel ${parcel.service_number ?? `#${parcel.id.slice(0, 8).toUpperCase()}`} is ${parcelStatusLabel(parcel.status, parcel.driver_arrived_at)}.`,
    pins?.dropoffPin ? `Delivery PIN: ${pins.dropoffPin}. Share it only after the parcel arrives.` : "",
    parcel.tracking_url ? `Track progress: ${parcel.tracking_url}` : "",
  ].filter(Boolean).join("\n") : "";
  const shareUrl = recipientDigits && parcel?.tracking_url
    ? `https://wa.me/${recipientDigits}?text=${encodeURIComponent(shareText)}`
    : null;

  const statusLabel = parcelStatusLabel(parcel?.status ?? "requested", parcel?.driver_arrived_at);
  const stageCopy = parcel ? parcelTrackingMessage(parcel.status, parcel.driver_arrived_at) : "";
  const showPulse = parcel ? parcel.status !== "delivered" && parcel.status !== "cancelled" : false;

  return <div className="customer-app cm-home cm-parcel-page cm-parcel-tracking-page">
    <CustomerHeader />
    <main className="cm-page cm-parcel-tracking-main">
      <div className="fp">
        {error && <p role="alert">{error}</p>}
        {parcel && <article>
          <ParcelRouteMap parcel={parcel} />
          <div className="fp-sheet">
            <div className="fp-status"><h1>{statusLabel}</h1><span className="fp-price">{money(parcel.fare_cents)}</span></div>
            <p className="fp-sub">{parcel.service_number ?? `Parcel #${parcel.id.slice(0, 8).toUpperCase()}`}</p>
            <ParcelProgress status={parcel.status} driverArrivedAt={parcel.driver_arrived_at} large />
            <p className="fp-sub" role="status" aria-live="polite">{showPulse && <span className="fp-pulse" />}<span>{stageCopy}</span></p>

            <div className="fp-trip">
              <div className="fp-stop"><span className="fp-dot" aria-hidden="true" /><span className="fp-stem" aria-hidden="true" />
                <small>Pick-up</small><b>{parcel.pickup_address}{parcel.pickup_landmark ? ` · ${parcel.pickup_landmark}` : ""}</b>
                <div className="fp-who">{parcel.sender_name} · {parcel.sender_phone_e164}</div></div>
              <div className="fp-stop is-to"><span className="fp-dot" aria-hidden="true" />
                <small>Drop-off</small><b>{parcel.dropoff_address}{parcel.dropoff_landmark ? ` · ${parcel.dropoff_landmark}` : ""}</b>
                <div className="fp-who">{parcel.recipient_name} · {parcel.recipient_phone_e164}</div></div>
            </div>

            <h2>Parcel</h2>
            <div className="fp-kv is-flush"><span>{parcel.description} · {parcel.parcel_size}</span></div>
            {parcel.image_urls?.length ? <div className="fp-thumbs" aria-label="Sender parcel photos">{parcel.image_urls.map((url, index) => <Image key={url} src={url} alt={`Sender parcel photo ${index + 1}`} width={56} height={56} unoptimized />)}</div> : null}
            {parcel.pickup_image_urls?.length ? <>
              <h2>Parcel at pickup</h2>
              <div className="fp-thumbs" aria-label="Driver pickup evidence photos">{parcel.pickup_image_urls.map((url, index) => <Image key={url} src={url} alt={`Driver pickup evidence photo ${index + 1}`} width={56} height={56} unoptimized />)}</div>
            </> : null}

            <h2>Fare</h2>
            <div className="fp-note is-flush">{parcel.payment_status === "pending"
              ? "Waiting for payment confirmation. A driver can claim the parcel after payment is confirmed."
              : parcel.payment_status === "failed" || parcel.payment_status === "refunded"
                ? "Payment was not completed. This parcel request is cancelled."
                : parcel.payment_status === "paid"
                  ? `${parcel.payment_received_method ? `${parcel.payment_received_method === "cash" ? "Cash" : "Card"} fare collected` : "Online payment received"}.`
                  : `Fare is due from the ${parcel.payer} to the driver.`}</div>
            <div className="fp-kv"><span>Parcel fare</span><span>{money(parcel.parcel_price_cents ?? parcel.fare_cents)}</span></div>
            <div className="fp-kv"><span>Service fee</span><span>{money(parcel.service_fee_cents ?? PARCEL_SERVICE_FEE_CENTS)}</span></div>
            {parcel.tip_amount ? <div className="fp-kv"><span>Driver tip</span><span>{money(Math.round(parcel.tip_amount * 100))}</span></div> : null}
            <div className="fp-kv is-t"><span>Total</span><span>{money(parcel.fare_cents)}</span></div>

            <h2>Handover codes</h2>
            {(pins?.pickupPin || pins?.dropoffPin) && <div className="fp-codes">
              {pins.pickupPin && <div className="fp-code"><small>Pick-up code</small><b>{pins.pickupPin}</b></div>}
              {pins.dropoffPin && <div className="fp-code"><small>Drop-off code</small><b>{pins.dropoffPin}</b></div>}
            </div>}
            {!pins?.dropoffPin && ["picked_up", "out_for_delivery"].includes(parcel.status) && <p className="fp-sub fp-mt8">The delivery PIN will appear here and be sent to both WhatsApp numbers after pickup.</p>}
            <p className="fp-sub fp-mt8">Give each code to the rider only when you hand over or receive the parcel.</p>
            {shareUrl && <a className="fp-btn ghost full fp-mt" href={shareUrl} target="_blank" rel="noopener noreferrer">{pins?.dropoffPin ? "Share update and delivery PIN on WhatsApp" : "Share tracking update on WhatsApp"}</a>}
            <Link className="fp-btn ghost full fp-mt22" href="/parcels">Send another parcel</Link>
          </div>
        </article>}
        <Link href="/parcels/history" className="fp-link fp-all">All parcel deliveries</Link>
      </div>
    </main>
  </div>;
}

type PublicParcel = {
  id: string;
  service_number?: string | null;
  status: string;
  status_label: string;
  parcel_size: "small" | "medium" | "large";
  requested_at: string;
  assigned_at: string | null;
  picked_up_at: string | null;
  out_for_delivery_at: string | null;
  driver_arrived_at: string | null;
  delivered_at: string | null;
  pickup_lat?: number | null;
  pickup_lng?: number | null;
  dropoff_lat?: number | null;
  dropoff_lng?: number | null;
  driver_location?: { lat: number; lng: number; last_seen_at: string } | null;
};

export function PublicParcelTracking({ token }: { token: string }) {
  const [parcel, setParcel] = useState<PublicParcel | null>(null);
  const [error, setError] = useState("");
  const reload = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch(`/api/parcels/track/${encodeURIComponent(token)}`, { cache: "no-store", signal });
      const body = await response.json() as { parcel?: PublicParcel; error?: string };
      if (!response.ok || !body.parcel) throw new Error(body.error ?? "Could not load this parcel.");
      if (signal?.aborted) return;
      setParcel(body.parcel);
      setError("");
    } catch (reason) {
      if (signal?.aborted) return;
      setError(reason instanceof Error ? reason.message : "Could not load this parcel.");
    }
  }, [token]);
  usePolling(reload, PARCEL_TRACKING_REFRESH_MS);

  return <div className="customer-app cm-home cm-parcel-page">
    <CustomerHeader />
    <main className="cm-page">
      <div className="fp">
        <div className="fp-head"><h1>Parcel tracking</h1></div>
        <p className="fp-sub fp-mt0">Live delivery progress shared by the sender.</p>
        {error && <p role="alert">{error}</p>}
        {parcel && <article className="fp-pc fp-mt22">
          <ParcelRouteMap parcel={parcel} />
          <div className="fp-pc1">
            <span className={`fp-pst${parcel.status === "delivered" || parcel.status === "cancelled" ? " ok" : ""}`}><i />{parcel.status_label}</span>
            <b className="fp-money">{parcel.service_number ?? `#${parcel.id.slice(0, 8).toUpperCase()}`}</b>
          </div>
          <ParcelProgress status={parcel.status} driverArrivedAt={parcel.driver_arrived_at} />
          <p className="fp-pstep" role="status" aria-live="polite">{parcelTrackingMessage(parcel.status, parcel.driver_arrived_at)}</p>
          <p className="fp-pstep">Local parcel · {parcel.parcel_size}</p>
          <p className="fp-pstep fp-mt8">Last updated {new Date(parcel.delivered_at ?? parcel.driver_arrived_at ?? parcel.out_for_delivery_at ?? parcel.picked_up_at ?? parcel.assigned_at ?? parcel.requested_at).toLocaleString("en-ZA")}</p>
          {parcel.status === "delivered" && parcel.delivered_at && <p className="fp-pstep">Delivered {new Date(parcel.delivered_at).toLocaleString("en-ZA")}.</p>}
        </article>}
      </div>
    </main>
  </div>;
}