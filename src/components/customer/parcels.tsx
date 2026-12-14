"use client";

import Link from "next/link";
import Image from "next/image";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { CustomerHeader } from "./customer-header";
import { requireSavedCustomerSession } from "@/lib/customer-session";
import { PARCEL_SERVICE_FEE_CENTS, PARCEL_SIZES, type ParcelSize, parcelQuote } from "@/lib/parcel-pricing";
import { parcelStatusLabel } from "@/lib/parcel-notifications";
import { uploadParcelImage } from "@/lib/parcel-images";
import { e164ToWaDigits, normalizePhone } from "@/lib/phone";
import { supabaseBrowser } from "@/lib/supabase/browser";

const DeliveryLocationPicker = dynamic(() => import("@/components/DeliveryLocationPicker"), { ssr: false });

type Parcel = {
  id: string;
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
  fare_cents: number;
  cash_collected_at?: string | null;
  driver_arrived_at?: string | null;
  requested_at: string;
  assigned_at?: string | null;
  picked_up_at?: string | null;
  out_for_delivery_at?: string | null;
  delivered_at?: string | null;
  tracking_url?: string;
  image_urls?: string[];
  pickup_image_urls?: string[];
};
type PaymentOption = "apple_pay" | "google_pay" | "card" | "saved_card" | "pay_online" | "cash_delivery" | "card_delivery";
type SavedCard = { id: string; brand: string | null; last4: string; exp_month: string | null; exp_year: string | null; nickname: string; is_default: boolean };
type ParcelPoint = { lat: number; lng: number };
type ParcelLocation = { formattedAddress: string; landmarkNote: string; lat: number; lng: number; accuracy: number | null };
type ParcelPins = { pickupPin: string | null; dropoffPin: string | null };
type ParcelPhoto = { id: string; file: File; uploadStatus: "uploading" | "uploaded" | "failed" };

const money = (cents: number) => new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR" }).format(cents / 100);
const whatsappDigits = (phone?: string | null) => {
  const normalized = phone ? normalizePhone(phone) : null;
  return normalized ? e164ToWaDigits(normalized) : null;
};

function ParcelSteps({ status, driverArrivedAt }: { status: string; driverArrivedAt?: string | null }) {
  const steps = ["requested", "assigned", "picked_up", "out_for_delivery", "delivered"];
  const current = status === "cancelled" ? -1 : steps.indexOf(status);
  return <div className="cm-parcel-steps" aria-label={`Parcel progress: ${parcelStatusLabel(status, driverArrivedAt)}`}>
    {steps.map((step, index) => <span key={step} className={`${index < current ? "is-done" : ""}${index === current && status !== "delivered" ? " is-current" : ""}`} title={parcelStatusLabel(step)} />)}
  </div>;
}

function parcelStage(status: string) {
  const stages = ["requested", "assigned", "picked_up", "out_for_delivery", "delivered"];
  return Math.max(1, stages.indexOf(status) + 1);
}

function ParcelRouteMap({ status, driverArrivedAt }: { status: string; driverArrivedAt?: string | null }) {
  const rider = status === "assigned" ? [70, 160] : status === "picked_up" ? [200, 115] : status === "out_for_delivery" ? driverArrivedAt ? [312, 70] : [290, 70] : null;
  return <svg className="cm-parcel-map" viewBox="0 0 390 232" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <rect width="390" height="232" fill="#ecefe6" />
    <rect x="236" y="30" width="118" height="72" rx="10" fill="#cfe6c4" />
    <path d="M-10 70H400M-10 160H400M70-10V240M200-10V240M312-10V240" stroke="#fff" strokeWidth="12" fill="none" />
    <path d="M-10 115L400 128" stroke="#fff" strokeWidth="7" />
    <path d="M70 160H200V70H312" stroke="#111411" strokeWidth="5" fill="none" strokeLinejoin="round" strokeLinecap="round" />
    <circle cx="70" cy="160" r="9" fill="#111411" /><circle cx="70" cy="160" r="3.5" fill="#fff" />
    <rect x="304" y="62" width="16" height="16" rx="3" fill="#111411" /><rect x="309" y="67" width="6" height="6" fill="#fff" />
    {rider && <g transform={`translate(${rider[0]} ${rider[1]})`}><circle r="17" fill="#111411" stroke="#fff" strokeWidth="3" /><circle r="5" fill="#fff" /></g>}
  </svg>;
}

function ParcelSizeIcon({ size }: { size: ParcelSize }) {
  if (size === "small") return <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="8" width="14" height="11" rx="2" /><path d="M9 8V6a3 3 0 0 1 6 0v2" /></svg>;
  if (size === "medium") return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m21 8-9-5-9 5 9 5 9-5Z" /><path d="M3 8v8l9 5 9-5V8M12 13v8" /></svg>;
  return <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="18" height="14" rx="2" /><path d="M3 11h18M10 6v5" /></svg>;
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
  const onlinePayment = !["cash_delivery", "card_delivery"].includes(paymentOption);
  const uploadingImages = images.filter((image) => image.uploadStatus === "uploading").length;
  const failedImages = images.filter((image) => image.uploadStatus === "failed").length;
  const createdRecipientDigits = whatsappDigits(recipientPhone);
  const createdShareText = created
    ? `FreshMade parcel #${created.id.slice(0, 8).toUpperCase()} is finding a driver. The delivery PIN will be sent after pickup is confirmed. Track progress: ${created.trackingUrl}`
    : "";
  const createdShareUrl = created && createdRecipientDigits
    ? `https://wa.me/${createdRecipientDigits}?text=${encodeURIComponent(createdShareText)}`
    : null;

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

  return <div className="customer-app cm-home cm-parcel-page cm-parcel-send-page">
    <CustomerHeader />
    <main className="cm-page">
      <header className="cm-parcel-heading">
        <h1>Send a parcel</h1>
        <Link className="cm-parcel-history-link" href="/parcels/history">My deliveries</Link>
      </header>
      {created && <section className="cm-parcel-tracking-card" role="status">
        <h2>Driver requested</h2>
        <p>Keep this pickup PIN for the driver. The delivery PIN will be sent after pickup is confirmed.</p>
        <div className="cm-parcel-pin-grid"><div><small>Pickup PIN · show the driver</small><strong>{created.pickupPin}</strong></div></div>
        {created.notificationWarning && <p className="cm-parcel-error" role="status">{created.notificationWarning}</p>}
        {createdShareUrl && <a className="cm-parcel-submit" href={createdShareUrl} target="_blank" rel="noopener noreferrer">Share tracking with recipient on WhatsApp</a>}
        <Link className="cm-parcel-submit" href={`/parcels/${created.id}`}>Track parcel</Link>
      </section>}
      <form className="cm-parcel-form" onSubmit={(event) => void submit(event)}>
        <section className="cm-parcel-route-form" aria-label="Delivery route">
          <div className="cm-parcel-route-stop">
            <span className="cm-parcel-route-dot" aria-hidden="true" />
            <span className="cm-parcel-route-stem" aria-hidden="true" />
            <div className="cm-parcel-address-row">
              <label className="cm-parcel-field"><small>Pick-up address</small>
                <input required minLength={5} maxLength={240} autoComplete="street-address" value={pickupAddress} onChange={(event) => setPickupAddress(event.target.value)} placeholder="Street, section and landmark" />
              </label>
              <button type="button" className="cm-parcel-map-button" onClick={() => setMapTarget("pickup")} aria-label="Choose pick-up on map">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s7-6.2 7-11a7 7 0 10-14 0c0 4.8 7 11 7 11z" /><circle cx="12" cy="10" r="2.5" /></svg>
                Map
              </button>
            </div>
            <label className="cm-parcel-field cm-parcel-row-field"><small>Landmark (optional)</small><input maxLength={160} value={pickupLandmark} onChange={(event) => setPickupLandmark(event.target.value)} placeholder="Gate, shop or nearby landmark" /></label>
            <div className="cm-parcel-fields-two">
              <label className="cm-parcel-field cm-parcel-row-field"><small>Your name</small><input required minLength={2} maxLength={100} autoComplete="name" value={senderName} onChange={(event) => setSenderName(event.target.value)} placeholder="Full name" /></label>
              <label className="cm-parcel-field cm-parcel-row-field"><small>WhatsApp number</small><input required type="tel" autoComplete="tel" value={senderPhone} onChange={(event) => setSenderPhone(event.target.value)} placeholder="082 123 4567" /></label>
            </div>
          </div>
          <div className="cm-parcel-route-stop is-dropoff">
            <span className="cm-parcel-route-dot" aria-hidden="true" />
            <div className="cm-parcel-address-row">
              <label className="cm-parcel-field"><small>Drop-off address</small>
                <input required minLength={5} maxLength={240} autoComplete="street-address" value={dropoffAddress} onChange={(event) => setDropoffAddress(event.target.value)} placeholder="Street, section and landmark" />
              </label>
              <button type="button" className="cm-parcel-map-button" onClick={() => setMapTarget("dropoff")} aria-label="Choose drop-off on map">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s7-6.2 7-11a7 7 0 10-14 0c0 4.8 7 11 7 11z" /><circle cx="12" cy="10" r="2.5" /></svg>
                Map
              </button>
            </div>
            <label className="cm-parcel-field cm-parcel-row-field"><small>Landmark (optional)</small><input maxLength={160} value={dropoffLandmark} onChange={(event) => setDropoffLandmark(event.target.value)} placeholder="Gate, shop or nearby landmark" /></label>
            <div className="cm-parcel-fields-two">
              <label className="cm-parcel-field cm-parcel-row-field"><small>Receiver name</small><input required minLength={2} maxLength={100} autoComplete="name" value={recipientName} onChange={(event) => setRecipientName(event.target.value)} placeholder="Full name" /></label>
              <label className="cm-parcel-field cm-parcel-row-field"><small>Receiver number</small><input required type="tel" autoComplete="tel" value={recipientPhone} onChange={(event) => setRecipientPhone(event.target.value)} placeholder="081 234 5678" /></label>
            </div>
            <label className="cm-parcel-consent cm-parcel-whatsapp-consent"><input type="checkbox" checked={whatsappUpdatesEnabled} onChange={(event) => setWhatsappUpdatesEnabled(event.target.checked)} /> Send WhatsApp status updates to both numbers. I confirm the recipient agreed to receive them.</label>
          </div>
        </section>
        <section className="cm-parcel-form-section cm-parcel-content-section">
          <h2>Parcel size</h2>
          <div className="cm-parcel-size-options">
            {(Object.keys(PARCEL_SIZES) as ParcelSize[]).map((option) => <label key={option} className={size === option ? "is-selected" : ""}>
              <input type="radio" name="parcel-size" value={option} checked={size === option} onChange={() => setSize(option)} />
              <span className="cm-parcel-size-icon"><ParcelSizeIcon size={option} /></span>
              <strong>{PARCEL_SIZES[option].label}</strong>
              <small>{PARCEL_SIZES[option].description} · Up to {PARCEL_SIZES[option].maxWeightKg} kg</small>
              <b>{money(PARCEL_SIZES[option].priceCents)}</b>
            </label>)}
          </div>
          <h2>What is inside?</h2>
          <label className="cm-parcel-field cm-parcel-plain-field"><input required minLength={3} maxLength={240} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="e.g. Documents, clothing, small box" /></label>
          <p className="cm-parcel-note">Parcel must fit the size and weight you choose.</p>
          <h2 className="cm-parcel-photo-heading">Parcel photos <span>Optional · up to 5</span></h2>
          <div className="cm-parcel-photos">
            {imagePreviews.map((url, index) => {
              const photo = images[index];
              return photo ? <div className="cm-parcel-photo" key={photo.id}>
                <Image src={url} alt={`Parcel photo ${index + 1}`} fill unoptimized />
                <button type="button" aria-label={`Remove parcel photo ${index + 1}`} onClick={() => {
                  imageUploads.current.delete(photo.id);
                  setImages((current) => current.filter((image) => image.id !== photo.id));
                }}>×</button>
              </div> : null;
            })}
            {images.length < 5 && <button type="button" className="cm-parcel-photo-add" onClick={() => photoInputRef.current?.click()}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>
              <strong>Add photo</strong><small>{images.length}/5</small>
            </button>}
          </div>
          <input ref={photoInputRef} className="cm-parcel-photo-input" type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(event) => {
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
          <p className="cm-parcel-photo-help" role="status">{images.length === 0
            ? "Photos upload automatically as soon as you add them."
            : uploadingImages
              ? `Uploading ${uploadingImages} of ${images.length} photos in the background…`
              : failedImages
                ? `${failedImages} photo upload${failedImages === 1 ? "" : "s"} failed. They will retry when you request the driver.`
                : `${images.length} photo${images.length === 1 ? "" : "s"} uploaded and ready.`}</p>
        </section>
        <section className="cm-parcel-form-section cm-parcel-content-section cm-parcel-payment-section">
          <h2>Payment method</h2>
          <div className="cm-pay-options" role="group" aria-label="Parcel payment method">
            {[walletOption, "card", "pay_online", "cash_delivery", "card_delivery"].map((option) => {
              const value = option as PaymentOption;
              const title = value === "apple_pay" ? "Apple Pay" : value === "google_pay" ? "Google Pay" : value === "pay_online" ? "Pay online" : value === "cash_delivery" ? "Cash to driver" : value === "card_delivery" ? "Card to driver" : "Credit or debit card";
              const selected = value === "card" ? paymentOption === "card" || paymentOption === "saved_card" : paymentOption === value;
              return <button type="button" key={value} aria-pressed={selected} onClick={() => setPaymentOption(value)} className={`cm-pay-row ${selected ? "is-selected" : ""}`}>
                <span className="cm-parcel-payment-icon" aria-hidden="true">{value === "cash_delivery" ? "R" : value === "card_delivery" || value === "card" || value === "saved_card" ? "▰" : value === "pay_online" ? "⇄" : "◉"}</span>
                <span className="cm-pay-copy"><strong>{title}</strong><small>{value === "cash_delivery" ? "Pay cash to the driver at pickup or drop-off." : value === "card_delivery" ? "Pay by card using the driver’s card machine." : value === "pay_online" ? "Choose an online payment method securely." : "Pay securely through Paystack."}</small></span>
                <i className="cm-pay-radio" aria-hidden />
              </button>;
            })}
          </div>
          {savedCards.length > 0 && <div className="cm-saved-cards">
            {savedCards.map((card) => <button type="button" key={card.id} className={`cm-saved-card ${paymentOption === "saved_card" && savedPaymentMethodId === card.id ? "is-selected" : ""}`} onClick={() => { setSavedPaymentMethodId(card.id); setPaymentOption("saved_card"); }}>
              <span><b>{card.nickname} ·••• {card.last4}</b><small>{card.brand ?? "Card"}{card.exp_month && card.exp_year ? ` · Exp ${card.exp_month}/${card.exp_year}` : ""}</small></span><i className="cm-pay-radio" aria-hidden />
            </button>)}
          </div>}
          {paymentOption === "card" && <div className="cm-pay-panel">
            <label className="cm-parcel-field">Card nickname (optional)<input maxLength={40} value={cardNickname} onChange={(event) => setCardNickname(event.target.value)} placeholder="e.g. My FNB card" /></label>
            <label className="cm-pay-save"><input type="checkbox" checked={saveCard} onChange={(event) => setSaveCard(event.target.checked)} /><span>Save this card for next time.</span></label>
          </div>}
          {onlinePayment && <label className="cm-parcel-field">Email for your payment
            <input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required={!email} placeholder="you@example.com" />
          </label>}
          {!onlinePayment && <>
            <h2>Who pays the rider?</h2>
            <div className="cm-parcel-payer-options">
              <label className={payer === "sender" ? "is-selected" : ""}><input type="radio" name="payer" checked={payer === "sender"} onChange={() => setPayer("sender")} /><span><b>I pay</b><small>{paymentOption === "card_delivery" ? "Card at pick-up" : "Cash at pick-up"}</small></span></label>
              <label className={payer === "recipient" ? "is-selected" : ""}><input type="radio" name="payer" checked={payer === "recipient"} onChange={() => setPayer("recipient")} /><span><b>Receiver pays</b><small>{paymentOption === "card_delivery" ? "Card at drop-off" : "Cash at drop-off"}</small></span></label>
            </div>
          </>}
          <p className="cm-parcel-note">Quotes cover local deliveries in the Lebowakgomo area.</p>
        </section>
        <label className="cm-parcel-consent"><input type="checkbox" required checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} /> No cash, weapons, drugs, alcohol, tobacco, hazardous items or live animals are included. I confirm the parcel contents and details are correct.</label>
        {error && <p className="cm-parcel-error" role="alert">{error}</p>}
        <div className="cm-parcel-total-card cm-parcel-submit-bar">
          <div className="cm-parcel-total-breakdown">
            <p className="cm-parcel-total">Parcel fare <strong>{money(parcelQuote(size).parcelPriceCents)}</strong></p>
            <p className="cm-parcel-total">Service fee <strong>{money(PARCEL_SERVICE_FEE_CENTS)}</strong></p>
            <p className="cm-parcel-total cm-parcel-total-due"><span>{PARCEL_SIZES[size].label} · includes {money(PARCEL_SERVICE_FEE_CENTS)} service fee</span><strong>{money(parcelQuote(size).totalCents)}</strong></p>
          </div>
          <button className="cm-parcel-submit" type="submit" disabled={busy || !confirmed || Boolean(created)}>{busy ? "Requesting rider…" : "Request rider"}</button>
        </div>
      </form>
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
  const reload = useCallback(async () => {
    try {
      const response = await fetch("/api/parcels", { cache: "no-store" });
      const body = await response.json() as { parcels?: Parcel[]; error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not load parcels.");
      setParcels(body.parcels ?? []);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load parcels.");
    } finally { setLoading(false); }
  }, []);
  useEffect(() => {
    void reload();
    const timer = window.setInterval(() => void reload(), 15000);
    return () => window.clearInterval(timer);
  }, [reload]);

  const liveParcels = parcels.filter((parcel) => !["delivered", "cancelled"].includes(parcel.status));
  const pastParcels = parcels.filter((parcel) => ["delivered", "cancelled"].includes(parcel.status));
  const visibleParcels = tab === "live" ? liveParcels : pastParcels;

  return <div className="customer-app cm-home cm-parcel-page">
    <CustomerHeader />
    <main className="cm-page">
      <header className="cm-parcel-heading cm-parcel-history-title"><h1>My parcels</h1></header>
      <div className="cm-parcel-history-tabs" role="group" aria-label="Parcel delivery history">
        <button type="button" aria-pressed={tab === "live"} onClick={() => setTab("live")}>In progress{liveParcels.length ? ` · ${liveParcels.length}` : ""}</button>
        <button type="button" aria-pressed={tab === "past"} onClick={() => setTab("past")}>Past</button>
      </div>
      {loading ? <p role="status">Loading deliveries…</p> : error ? <p role="alert">{error}</p> : visibleParcels.length ? <div className="cm-parcel-history">
        {visibleParcels.map((parcel) => {
          const stage = parcelStage(parcel.status);
          const step = parcel.status === "delivered"
            ? `Delivered · ${new Date(parcel.delivered_at ?? parcel.requested_at).toLocaleString("en-ZA")}`
            : parcel.status === "cancelled"
              ? "Delivery cancelled"
              : `Step ${stage} of 5 · ${parcelStatusLabel(parcel.status, parcel.driver_arrived_at)}`;
          return <Link href={`/parcels/${parcel.id}`} key={parcel.id} className="cm-parcel-history-card">
            <div className="cm-parcel-history-heading">
              <strong className={`cm-parcel-status${parcel.status === "delivered" ? " is-done" : ""}`}><i />{parcelStatusLabel(parcel.status, parcel.driver_arrived_at)}</strong>
              <span>{money(parcel.fare_cents)}</span>
            </div>
            <ParcelSteps status={parcel.status} driverArrivedAt={parcel.driver_arrived_at} />
            <p className="cm-parcel-step-copy">{step}</p>
            <div className="cm-parcel-card-route"><span>{parcel.pickup_address}</span><span>{parcel.dropoff_address}</span></div>
            <small>{parcel.description} · {new Date(parcel.requested_at).toLocaleString("en-ZA")}</small>
          </Link>;
        })}
      </div> : <div className="cm-parcel-empty">{tab === "live" ? "No parcels on the way." : "No past parcels yet."}</div>}
      <Link className="cm-parcel-submit cm-parcel-history-send" href="/parcels">Send a parcel</Link>
    </main>
  </div>;
}

export function ParcelTracking({ id }: { id: string }) {
  const [parcel, setParcel] = useState<Parcel | null>(null);
  const [pins, setPins] = useState<ParcelPins | null>(null);
  const [error, setError] = useState("");
  const reload = useCallback(async () => {
    try {
      const response = await fetch(`/api/parcels/${id}`, { cache: "no-store" });
      const body = await response.json() as { parcel?: Parcel; pins?: ParcelPins; error?: string };
      if (!response.ok || !body.parcel) throw new Error(body.error ?? "Could not load this parcel.");
      setParcel(body.parcel);
      setPins(body.pins ?? null);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load this parcel.");
    }
  }, [id]);
  useEffect(() => {
    void reload();
    const timer = window.setInterval(() => void reload(), 10000);
    return () => window.clearInterval(timer);
  }, [reload]);
  const recipientDigits = whatsappDigits(parcel?.recipient_phone_e164);
  const shareText = parcel ? [
    `FreshMade parcel #${parcel.id.slice(0, 8).toUpperCase()} is ${parcelStatusLabel(parcel.status, parcel.driver_arrived_at)}.`,
    pins?.dropoffPin ? `Delivery PIN: ${pins.dropoffPin}. Share it only after the parcel arrives.` : "",
    parcel.tracking_url ? `Track progress: ${parcel.tracking_url}` : "",
  ].filter(Boolean).join("\n") : "";
  const shareUrl = recipientDigits && parcel?.tracking_url
    ? `https://wa.me/${recipientDigits}?text=${encodeURIComponent(shareText)}`
    : null;

  const statusLabel = parcelStatusLabel(parcel?.status ?? "requested", parcel?.driver_arrived_at);
  const stage = parcelStage(parcel?.status ?? "requested");
  const stageCopy = parcel
    ? parcel.status === "requested" ? "Looking for a rider near the pick-up address."
      : parcel.status === "assigned" ? "A driver has accepted this delivery."
        : parcel.status === "picked_up" ? "Your parcel is on its way."
          : parcel.status === "out_for_delivery" && parcel.driver_arrived_at ? "Your driver is outside the drop-off address."
            : parcel.status === "out_for_delivery" ? "Your parcel is on its way to the recipient."
              : parcel.status === "delivered" ? "Delivered. Thanks for using FreshMade."
                : "This parcel request was cancelled."
    : "";
  const riderOnRoute = parcel?.status === "assigned" || parcel?.status === "picked_up" || parcel?.status === "out_for_delivery";
  const stageDescriptions = [
    "Looking for a rider nearby",
    "Driver is heading to pick up",
    "On the way to drop-off",
    parcel?.driver_arrived_at ? "Driver is outside" : "Driver is on the way",
    parcel?.status === "delivered" ? `Delivered · ${new Date(parcel.delivered_at ?? parcel.requested_at).toLocaleString("en-ZA")}` : "Delivered",
  ];

  return <div className="customer-app cm-home cm-parcel-page cm-parcel-tracking-page">
    <CustomerHeader />
    <main className="cm-page cm-parcel-tracking-main">
      {error && <p role="alert">{error}</p>}
      {parcel && <article className="cm-parcel-tracking-card">
        <ParcelRouteMap status={parcel.status} driverArrivedAt={parcel.driver_arrived_at} />
        <div className="cm-parcel-tracking-sheet">
        <div className="cm-parcel-tracking-status"><h1>{statusLabel}</h1><span>{money(parcel.fare_cents)}</span></div>
        <ParcelSteps status={parcel.status} driverArrivedAt={parcel.driver_arrived_at} />
        <p className="cm-parcel-tracking-sub"><i className={riderOnRoute && parcel.status !== "delivered" ? "is-pulsing" : parcel.status === "delivered" || parcel.status === "cancelled" ? "is-hidden" : ""} />{stageCopy}</p>
        <div className="cm-parcel-trip">
          <div><small>Pick-up</small><strong>{parcel.pickup_address}{parcel.pickup_landmark ? ` · ${parcel.pickup_landmark}` : ""}</strong><span>{parcel.sender_name} · {parcel.sender_phone_e164}</span></div>
          <div><small>Drop-off</small><strong>{parcel.dropoff_address}{parcel.dropoff_landmark ? ` · ${parcel.dropoff_landmark}` : ""}</strong><span>{parcel.recipient_name} · {parcel.recipient_phone_e164}</span></div>
        </div>
        <h2>Parcel</h2>
        <p className="cm-parcel-tracking-item">{parcel.description} · {parcel.parcel_size}</p>
        {parcel.image_urls?.length ? <div className="cm-parcel-photos" aria-label="Sender parcel photos">{parcel.image_urls.map((url, index) => <Image key={url} src={url} alt={`Sender parcel photo ${index + 1}`} width={240} height={180} unoptimized />)}</div> : null}
        {parcel.pickup_image_urls?.length ? <>
          <h2>Parcel at pickup</h2>
          <div className="cm-parcel-photos" aria-label="Driver pickup evidence photos">{parcel.pickup_image_urls.map((url, index) => <Image key={url} src={url} alt={`Driver pickup evidence photo ${index + 1}`} width={240} height={180} unoptimized />)}</div>
        </> : null}
        <h2>Fare</h2>
        <p className="cm-parcel-note">{parcel.payment_status === "pending"
          ? "Waiting for payment confirmation. A driver can claim the parcel after payment is confirmed."
          : parcel.payment_status === "failed" || parcel.payment_status === "refunded"
            ? "Payment was not completed. This parcel request is cancelled."
            : parcel.payment_status === "paid"
              ? `${parcel.payment_received_method ? `${parcel.payment_received_method === "cash" ? "Cash" : "Card"} fare collected` : "Online payment received"}.`
              : `Fare is due from the ${parcel.payer} to the driver.`}</p>
        <p className="cm-parcel-total">Parcel fare <strong>{money(parcel.parcel_price_cents ?? parcel.fare_cents)}</strong></p>
        <p className="cm-parcel-total">Service fee <strong>{money(parcel.service_fee_cents ?? PARCEL_SERVICE_FEE_CENTS)}</strong></p>
        <p className="cm-parcel-total cm-parcel-total-due"><span>Total</span><strong>{money(parcel.fare_cents)}</strong></p>
        <h2>Handover codes</h2>
        {shareUrl && <a className="cm-parcel-submit" href={shareUrl} target="_blank" rel="noopener noreferrer">{pins?.dropoffPin ? "Share update and delivery PIN on WhatsApp" : "Share tracking update on WhatsApp"}</a>}
        {(pins?.pickupPin || pins?.dropoffPin) && <div className="cm-parcel-pin-grid">
          {pins.pickupPin && <div><small>Pickup handover PIN · show the driver</small><strong>{pins.pickupPin}</strong></div>}
          {pins.dropoffPin && <div><small>Delivery PIN · share with recipient</small><strong>{pins.dropoffPin}</strong></div>}
        </div>}
        {!pins?.dropoffPin && ["picked_up", "out_for_delivery"].includes(parcel.status) && <p className="cm-parcel-note">The delivery PIN will appear here and be sent to both WhatsApp numbers after pickup.</p>}
        <p className="cm-parcel-code-help">Give each code to the rider only when you hand over or receive the parcel.</p>
        <ol className="cm-parcel-stage-list">{stageDescriptions.map((description, index) => <li key={description} className={index < stage ? "is-done" : ""}>{description}</li>)}</ol>
        <Link className="cm-parcel-submit cm-parcel-track-another" href="/parcels">Send another parcel</Link>
        </div>
      </article>}
      <Link href="/parcels/history" className="cm-parcel-history-link cm-parcel-all-deliveries">All parcel deliveries</Link>
    </main>
  </div>;
}

type PublicParcel = {
  id: string;
  status: string;
  status_label: string;
  parcel_size: "small" | "medium" | "large";
  requested_at: string;
  assigned_at: string | null;
  picked_up_at: string | null;
  out_for_delivery_at: string | null;
  driver_arrived_at: string | null;
  delivered_at: string | null;
};

export function PublicParcelTracking({ token }: { token: string }) {
  const [parcel, setParcel] = useState<PublicParcel | null>(null);
  const [error, setError] = useState("");
  const reload = useCallback(async () => {
    try {
      const response = await fetch(`/api/parcels/track/${encodeURIComponent(token)}`, { cache: "no-store" });
      const body = await response.json() as { parcel?: PublicParcel; error?: string };
      if (!response.ok || !body.parcel) throw new Error(body.error ?? "Could not load this parcel.");
      setParcel(body.parcel);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load this parcel.");
    }
  }, [token]);
  useEffect(() => {
    void reload();
    const timer = window.setInterval(() => void reload(), 10000);
    return () => window.clearInterval(timer);
  }, [reload]);

  return <div className="customer-app cm-home cm-parcel-page">
    <CustomerHeader />
    <main className="cm-page">
      <header className="cm-browse-heading"><p className="cm-orders-eyebrow">LOCAL COURIER</p><h1>Parcel tracking</h1><p>Live delivery progress shared by the sender.</p></header>
      {error && <p role="alert">{error}</p>}
      {parcel && <article className="cm-parcel-tracking-card">
        <div className="cm-parcel-history-heading"><strong>{parcel.status_label}</strong><span>#{parcel.id.slice(0, 8).toUpperCase()}</span></div>
        <ParcelSteps status={parcel.status} driverArrivedAt={parcel.driver_arrived_at} />
        <p className="cm-parcel-tracking-item">Local parcel · {parcel.parcel_size}</p>
        <p className="cm-parcel-note">Last updated {new Date(parcel.delivered_at ?? parcel.driver_arrived_at ?? parcel.out_for_delivery_at ?? parcel.picked_up_at ?? parcel.assigned_at ?? parcel.requested_at).toLocaleString("en-ZA")}</p>
        {parcel.status === "delivered" && parcel.delivered_at && <p className="cm-parcel-note">Delivered {new Date(parcel.delivered_at).toLocaleString("en-ZA")}.</p>}
      </article>}
    </main>
  </div>;
}
