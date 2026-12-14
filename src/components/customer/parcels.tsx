"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { CustomerHeader } from "./customer-header";
import { requireSavedCustomerSession } from "@/lib/customer-session";
import { PARCEL_SERVICE_FEE_CENTS, PARCEL_SIZES, type ParcelSize, parcelQuote } from "@/lib/parcel-pricing";
import { parcelStatusLabel } from "@/lib/parcel-notifications";
import { e164ToWaDigits, normalizePhone } from "@/lib/phone";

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
};

const money = (cents: number) => new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR" }).format(cents / 100);
const whatsappDigits = (phone?: string | null) => {
  const normalized = phone ? normalizePhone(phone) : null;
  return normalized ? e164ToWaDigits(normalized) : null;
};

function ParcelSteps({ status, driverArrivedAt }: { status: string; driverArrivedAt?: string | null }) {
  const steps = ["requested", "assigned", "picked_up", "out_for_delivery", "delivered"];
  const current = steps.indexOf(status);
  return <div className="cm-parcel-steps" aria-label={`Parcel progress: ${parcelStatusLabel(status, driverArrivedAt)}`}>
    {steps.map((step, index) => <span key={step} className={index <= current ? "is-done" : ""} title={parcelStatusLabel(step)} />)}
  </div>;
}

export function ParcelRequest() {
  const [size, setSize] = useState<ParcelSize>("small");
  const [pickupAddress, setPickupAddress] = useState("");
  const [pickupLandmark, setPickupLandmark] = useState("");
  const [senderName, setSenderName] = useState("");
  const [senderPhone, setSenderPhone] = useState("");
  const [dropoffAddress, setDropoffAddress] = useState("");
  const [dropoffLandmark, setDropoffLandmark] = useState("");
  const [recipientName, setRecipientName] = useState("");
  const [recipientPhone, setRecipientPhone] = useState("");
  const [description, setDescription] = useState("");
  const [payer, setPayer] = useState<"sender" | "recipient">("sender");
  const [confirmed, setConfirmed] = useState(false);
  const [whatsappUpdatesEnabled, setWhatsappUpdatesEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<{ id: string; pickupPin: string; dropoffPin: string; trackingUrl: string; notificationWarning?: string } | null>(null);
  const createdRecipientDigits = whatsappDigits(recipientPhone);
  const createdShareText = created
    ? `FreshMade parcel #${created.id.slice(0, 8).toUpperCase()} is finding a driver. Delivery PIN: ${created.dropoffPin}. Share it only after the parcel arrives. Track progress: ${created.trackingUrl}`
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

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await requireSavedCustomerSession();
      const response = await fetch("/api/parcels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          parcelSize: size, description, pickupAddress, pickupLandmark, senderName, senderPhone,
          dropoffAddress, dropoffLandmark, recipientName, recipientPhone, payer, whatsappUpdatesEnabled,
        }),
      });
      const body = await response.json() as { parcel?: Parcel; pickupPin?: string; dropoffPin?: string; trackingUrl?: string; notificationWarning?: string; error?: string };
      if (!response.ok || !body.parcel || !body.pickupPin || !body.dropoffPin || !body.trackingUrl) throw new Error(body.error ?? "Could not request a parcel delivery.");
      setCreated({ id: body.parcel.id, pickupPin: body.pickupPin, dropoffPin: body.dropoffPin, trackingUrl: body.trackingUrl, notificationWarning: body.notificationWarning });
      try {
        sessionStorage.setItem(`freshmade-parcel-pins:${body.parcel.id}`, JSON.stringify({ pickupPin: body.pickupPin, dropoffPin: body.dropoffPin }));
      } catch {
        setBusy(false);
        return;
      }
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

  return <div className="customer-app cm-home cm-parcel-page">
    <CustomerHeader />
    <main className="cm-page">
      <header className="cm-parcel-heading">
        <h1>Send a parcel</h1>
        <Link className="cm-parcel-history-link" href="/parcels/history">My parcel deliveries</Link>
      </header>
      {created && <section className="cm-parcel-tracking-card" role="status">
        <h2>Driver requested</h2>
        <p>Save these handover PINs and share the delivery PIN with the recipient.</p>
        <div className="cm-parcel-pin-grid"><div><small>Pickup PIN</small><strong>{created.pickupPin}</strong></div><div><small>Delivery PIN · share with recipient</small><strong>{created.dropoffPin}</strong></div></div>
        {created.notificationWarning && <p className="cm-parcel-error" role="status">{created.notificationWarning}</p>}
        {createdShareUrl && <a className="cm-parcel-submit" href={createdShareUrl} target="_blank" rel="noopener noreferrer">Share delivery PIN and tracking on WhatsApp</a>}
        <Link className="cm-parcel-submit" href={`/parcels/${created.id}`}>Track parcel</Link>
      </section>}
      <form className="cm-parcel-form" onSubmit={(event) => void submit(event)}>
        <section className="cm-parcel-form-section">
          <h2>Pick up</h2>
          <label className="cm-parcel-field">Pick-up address
            <input required minLength={5} maxLength={240} autoComplete="street-address" value={pickupAddress} onChange={(event) => setPickupAddress(event.target.value)} placeholder="Street, section and landmark" />
          </label>
          <label className="cm-parcel-field">Pickup landmark <span>Optional</span><input maxLength={160} value={pickupLandmark} onChange={(event) => setPickupLandmark(event.target.value)} placeholder="Gate, shop or nearby landmark" /></label>
          <div className="cm-parcel-fields-two">
            <label className="cm-parcel-field">Your name<input required minLength={2} maxLength={100} autoComplete="name" value={senderName} onChange={(event) => setSenderName(event.target.value)} /></label>
            <label className="cm-parcel-field">Your WhatsApp number<input required type="tel" autoComplete="tel" value={senderPhone} onChange={(event) => setSenderPhone(event.target.value)} placeholder="e.g. 082 123 4567" /></label>
          </div>
        </section>
        <section className="cm-parcel-form-section">
          <h2>Drop off</h2>
          <label className="cm-parcel-field">Drop-off address
            <input required minLength={5} maxLength={240} autoComplete="street-address" value={dropoffAddress} onChange={(event) => setDropoffAddress(event.target.value)} placeholder="Where must it go?" />
          </label>
          <label className="cm-parcel-field">Drop-off landmark <span>Optional</span><input maxLength={160} value={dropoffLandmark} onChange={(event) => setDropoffLandmark(event.target.value)} placeholder="Gate, shop or nearby landmark" /></label>
          <div className="cm-parcel-fields-two">
            <label className="cm-parcel-field">Receiver name<input required minLength={2} maxLength={100} autoComplete="name" value={recipientName} onChange={(event) => setRecipientName(event.target.value)} /></label>
            <label className="cm-parcel-field">Receiver number<input required type="tel" autoComplete="tel" value={recipientPhone} onChange={(event) => setRecipientPhone(event.target.value)} placeholder="e.g. 071 234 5678" /></label>
          </div>
          <label className="cm-parcel-consent"><input type="checkbox" checked={whatsappUpdatesEnabled} onChange={(event) => setWhatsappUpdatesEnabled(event.target.checked)} /> Send WhatsApp status updates to both numbers. I confirm the recipient agreed to receive them.</label>
        </section>
        <section className="cm-parcel-form-section">
          <h2>Parcel</h2>
          <div className="cm-parcel-size-options">
            {(Object.keys(PARCEL_SIZES) as ParcelSize[]).map((option) => <label key={option} className={size === option ? "is-selected" : ""}>
              <input type="radio" name="parcel-size" value={option} checked={size === option} onChange={() => setSize(option)} />
              <strong>{PARCEL_SIZES[option].label}</strong>
              <small>{PARCEL_SIZES[option].description} · Up to {PARCEL_SIZES[option].maxWeightKg} kg</small>
              <b>{money(PARCEL_SIZES[option].priceCents)}</b>
            </label>)}
          </div>
          <label className="cm-parcel-field">What is inside?
            <input required minLength={3} maxLength={240} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="e.g. Documents, clothing, small box" />
          </label>
          <p className="cm-parcel-note">Parcel must fit the selected size and weight.</p>
        </section>
        <section className="cm-parcel-form-section">
          <h2>Who pays the rider?</h2>
          <div className="cm-parcel-payer-options">
            <label className={payer === "sender" ? "is-selected" : ""}><input type="radio" name="payer" checked={payer === "sender"} onChange={() => setPayer("sender")} /><span><b>I pay</b><small>Cash at pick-up</small></span></label>
            <label className={payer === "recipient" ? "is-selected" : ""}><input type="radio" name="payer" checked={payer === "recipient"} onChange={() => setPayer("recipient")} /><span><b>Receiver pays</b><small>Cash at drop-off</small></span></label>
          </div>
          <p className="cm-parcel-note">The total is paid in cash to the driver. This quote is for local deliveries in the Lebowakgomo area.</p>
        </section>
        <label className="cm-parcel-consent"><input type="checkbox" required checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} /> No cash, weapons, drugs, alcohol, tobacco, hazardous items or live animals are included. I confirm the parcel contents and details are correct.</label>
        {error && <p className="cm-parcel-error" role="alert">{error}</p>}
        <div className="cm-parcel-total-card">
          <div className="cm-parcel-total-breakdown">
            <p className="cm-parcel-total">Parcel fare <strong>{money(parcelQuote(size).parcelPriceCents)}</strong></p>
            <p className="cm-parcel-total">Service fee <strong>{money(PARCEL_SERVICE_FEE_CENTS)}</strong></p>
            <p className="cm-parcel-total cm-parcel-total-due"><span>Total incl. service fee</span><strong>{money(parcelQuote(size).totalCents)}</strong></p>
          </div>
          <button className="cm-parcel-submit" type="submit" disabled={busy || !confirmed || Boolean(created)}>{busy ? "Requesting driver…" : "Request rider"}</button>
        </div>
      </form>
    </main>
  </div>;
}

export function ParcelHistory() {
  const [parcels, setParcels] = useState<Parcel[]>([]);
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

  return <div className="customer-app cm-home cm-parcel-page">
    <CustomerHeader />
    <main className="cm-page">
      <header className="cm-browse-heading"><p className="cm-orders-eyebrow">LOCAL COURIER</p><h1>My parcels</h1><p>Track deliveries you have requested.</p></header>
      {loading ? <p role="status">Loading deliveries…</p> : error ? <p role="alert">{error}</p> : parcels.length ? <div className="cm-parcel-history">
        {parcels.map((parcel) => <Link href={`/parcels/${parcel.id}`} key={parcel.id} className="cm-parcel-history-card">
          <div className="cm-parcel-history-heading"><strong>{parcelStatusLabel(parcel.status, parcel.driver_arrived_at)}</strong><span>{money(parcel.fare_cents)}</span></div>
          <ParcelSteps status={parcel.status} driverArrivedAt={parcel.driver_arrived_at} />
          <p>{parcel.pickup_address} <span>→</span> {parcel.dropoff_address}</p>
          <small>{parcel.description} · {new Date(parcel.requested_at).toLocaleString("en-ZA")}</small>
        </Link>)}
      </div> : <section className="cm-browse-empty"><h2>No parcel deliveries yet</h2><p>Your bookings and tracking will appear here.</p><Link className="cm-parcel-submit" href="/parcels">Send a parcel</Link></section>}
    </main>
  </div>;
}

export function ParcelTracking({ id }: { id: string }) {
  const [parcel, setParcel] = useState<Parcel | null>(null);
  const [pins, setPins] = useState<{ pickupPin: string; dropoffPin: string } | null>(null);
  const [error, setError] = useState("");
  const reload = useCallback(async () => {
    try {
      const response = await fetch(`/api/parcels/${id}`, { cache: "no-store" });
      const body = await response.json() as { parcel?: Parcel; error?: string };
      if (!response.ok || !body.parcel) throw new Error(body.error ?? "Could not load this parcel.");
      setParcel(body.parcel);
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
  useEffect(() => {
    try {
      setPins(JSON.parse(sessionStorage.getItem(`freshmade-parcel-pins:${id}`) ?? "null") as { pickupPin: string; dropoffPin: string } | null);
    } catch { setPins(null); }
  }, [id]);
  const recipientDigits = whatsappDigits(parcel?.recipient_phone_e164);
  const shareText = parcel ? [
    `FreshMade parcel #${parcel.id.slice(0, 8).toUpperCase()} is ${parcelStatusLabel(parcel.status, parcel.driver_arrived_at)}.`,
    pins ? `Delivery PIN: ${pins.dropoffPin}. Share it only after the parcel arrives.` : "",
    parcel.tracking_url ? `Track progress: ${parcel.tracking_url}` : "",
  ].filter(Boolean).join("\n") : "";
  const shareUrl = recipientDigits && parcel?.tracking_url
    ? `https://wa.me/${recipientDigits}?text=${encodeURIComponent(shareText)}`
    : null;

  return <div className="customer-app cm-home cm-parcel-page">
    <CustomerHeader />
    <main className="cm-page">
      <header className="cm-browse-heading"><p className="cm-orders-eyebrow">LOCAL COURIER</p><h1>Parcel tracking</h1><p>Follow your local delivery from request to handover.</p></header>
      {error && <p role="alert">{error}</p>}
      {parcel && <article className="cm-parcel-tracking-card">
        <div className="cm-parcel-history-heading"><strong>{parcelStatusLabel(parcel.status, parcel.driver_arrived_at)}</strong><span>{money(parcel.fare_cents)}</span></div>
        <ParcelSteps status={parcel.status} driverArrivedAt={parcel.driver_arrived_at} />
        <p className="cm-parcel-tracking-item">{parcel.description} · {parcel.parcel_size}</p>
        <div className="cm-parcel-route"><div><b>Pickup</b><p>{parcel.pickup_address}{parcel.pickup_landmark ? ` · ${parcel.pickup_landmark}` : ""}</p><small>{parcel.sender_name} · {parcel.sender_phone_e164}</small></div><span aria-hidden="true">↓</span><div><b>Drop-off</b><p>{parcel.dropoff_address}{parcel.dropoff_landmark ? ` · ${parcel.dropoff_landmark}` : ""}</p><small>{parcel.recipient_name} · {parcel.recipient_phone_e164}</small></div></div>
        <p className="cm-parcel-note">{parcel.cash_collected_at ? "Cash fare collected by the driver." : `Cash fare is due from the ${parcel.payer} to the driver.`}</p>
        <p className="cm-parcel-total">Parcel fare <strong>{money(parcel.parcel_price_cents ?? parcel.fare_cents)}</strong></p>
        <p className="cm-parcel-total">Service fee <strong>{money(parcel.service_fee_cents ?? PARCEL_SERVICE_FEE_CENTS)}</strong></p>
        {shareUrl && <a className="cm-parcel-submit" href={shareUrl} target="_blank" rel="noopener noreferrer">Share update and PIN with recipient on WhatsApp</a>}
        {pins ? <div className="cm-parcel-pin-grid">
          {parcel.status === "requested" || parcel.status === "assigned" ? <div><small>Pickup handover PIN · give to sender</small><strong>{pins.pickupPin}</strong></div> : null}
          {parcel.status !== "delivered" && parcel.status !== "cancelled" ? <div><small>Delivery PIN · share with recipient</small><strong>{pins.dropoffPin}</strong></div> : null}
        </div> : parcel.status !== "delivered" && parcel.status !== "cancelled" ? <p className="cm-parcel-note">Handover PINs are shown once after booking on the device used to request the delivery. Keep the delivery PIN private and share it only with the recipient.</p> : null}
      </article>}
      <Link href="/parcels/history" className="cm-parcel-history-link">All parcel deliveries</Link>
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
