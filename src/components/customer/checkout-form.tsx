"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CustomerSession, useCart } from "./cart-store";

export function CheckoutForm() {
  const cart = useCart();
  const router = useRouter();
  const [fulfilment, setFulfilment] = useState<"delivery" | "collection">("delivery");
  const [paymentMethod, setPaymentMethod] = useState<"card" | "eft" | "cash">("card");
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [landmark, setLandmark] = useState("");
  const [note, setNote] = useState("");
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [cashAllowed, setCashAllowed] = useState(false);
  const paymentOptions: ("card" | "eft" | "cash")[] = fulfilment === "collection" ? ["card", "eft", "cash"] : ["card", "eft"];

  useEffect(() => {
    if (fulfilment !== "collection" || !contactPhone.trim() || !cart.lines.length) {
      setCashAllowed(false);
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      void fetch("/api/cart/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lines: cart.lines.map(({ productId, qty }) => ({ productId, qty })), fulfilment: "collection", phone: contactPhone }),
      }).then(async (response) => {
        const result = await response.json() as { cashAllowed?: boolean };
        if (active && response.ok) setCashAllowed(Boolean(result.cashAllowed));
        else if (active) setCashAllowed(false);
      }).catch(() => { if (active) setCashAllowed(false); });
    }, 350);
    return () => { active = false; window.clearTimeout(timer); };
  }, [cart.lines, contactPhone, fulfilment]);

  useEffect(() => {
    if (!cashAllowed && paymentMethod === "cash") setPaymentMethod("card");
  }, [cashAllowed, paymentMethod]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      let coords: { lat: number; lng: number } | undefined;
      if (fulfilment === "delivery") {
        try {
          const saved = localStorage.getItem("freshamade-location");
          const location = saved ? JSON.parse(saved) as { lat?: number; lng?: number } : null;
          if (location && Number.isFinite(location.lat) && Number.isFinite(location.lng)) coords = { lat: location.lat!, lng: location.lng! };
        } catch { /* Fall back to the browser location picker. */ }
        if (!coords) {
          coords = await new Promise((resolve, reject) => {
            if (!navigator.geolocation) return reject(new Error("Enable location or choose collection."));
            navigator.geolocation.getCurrentPosition(
              ({ coords: point }) => resolve({ lat: point.latitude, lng: point.longitude }),
              () => reject(new Error("We need your delivery location. Allow location access or choose collection.")),
              { enableHighAccuracy: true, timeout: 10000 },
            );
          });
          try { localStorage.setItem("freshamade-location", JSON.stringify(coords)); } catch { /* Location storage is optional. */ }
        }
      }
      const response = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lines: cart.lines.map(({ productId, qty }) => ({ productId, qty })),
          fulfilment, paymentMethod, contactName, contactPhone, landmark, note, consent, ...coords,
          ref: typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("ref") : null,
        }),
      });
      const body = await response.json() as { error?: string; orderIds?: string[]; groupId?: string; redirectUrl?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not place your order.");
      cart.clear();
      if (body.redirectUrl) window.location.assign(body.redirectUrl);
      else if (body.orderIds?.[0]) router.push(`/orders/${body.orderIds[0]}`);
      else if (body.groupId) router.push(`/orders?paid=${body.groupId}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not place your order.");
    } finally {
      setBusy(false);
    }
  }

  if (!cart.lines.length) return <section className="card p-8 text-center"><h2 className="text-xl font-bold">Your cart is empty</h2><Link className="btn btn-primary mt-4 w-full" href="/">Find local food</Link></section>;
  return (
    <><CustomerSession /><form onSubmit={submit} className="space-y-5">
      <fieldset className="card p-4"><legend className="px-1 font-bold">How would you like your order?</legend><div className="mt-3 grid grid-cols-2 gap-3">{(["delivery", "collection"] as const).map((value) => <button type="button" key={value} onClick={() => { setFulfilment(value); if (value === "delivery" && paymentMethod === "cash") setPaymentMethod("card"); }} className={`btn ${fulfilment === value ? "btn-primary" : "btn-secondary"}`}>{value === "delivery" ? "Delivery" : "Collection"}</button>)}</div></fieldset>
      <fieldset className="card space-y-3 p-4"><legend className="px-1 font-bold">Your details</legend><label className="block text-sm font-semibold">Name<input required minLength={2} maxLength={60} className="field mt-1" value={contactName} onChange={(event) => setContactName(event.target.value)} autoComplete="name" /></label><label className="block text-sm font-semibold">WhatsApp number<input required className="field mt-1" value={contactPhone} onChange={(event) => setContactPhone(event.target.value)} placeholder="082 123 4567" inputMode="tel" autoComplete="tel" /></label></fieldset>
      {fulfilment === "delivery" && <fieldset className="card space-y-3 p-4"><legend className="px-1 font-bold">Delivery address</legend><p className="text-sm text-[var(--text-2)]">Your current location is used to calculate delivery distance.</p><label className="block text-sm font-semibold">Gate, landmark or directions<input required maxLength={200} className="field mt-1" value={landmark} onChange={(event) => setLandmark(event.target.value)} placeholder="e.g. Blue gate opposite the clinic" /></label><label className="block text-sm font-semibold">Extra note (optional)<textarea className="field mt-1" value={note} onChange={(event) => setNote(event.target.value)} maxLength={300} rows={2} /></label></fieldset>}
      <fieldset className="card p-4"><legend className="px-1 font-bold">Payment</legend><div className="mt-3 grid gap-2 sm:grid-cols-2">{paymentOptions.map((value) => {
        const disabled = value === "cash" && !cashAllowed;
        return <button type="button" key={value} disabled={disabled} onClick={() => setPaymentMethod(value)} className={`min-h-12 rounded-xl border px-3 text-left font-semibold disabled:cursor-not-allowed disabled:opacity-60 ${paymentMethod === value ? "border-[var(--primary-600)] bg-[var(--primary-50)]" : "border-[var(--line)]"}`}>{value === "eft" ? "Instant EFT" : value === "cash" ? "Cash at the vendor" : "Card"}{value === "cash" && <span className="mt-1 block text-xs text-[var(--text-2)]">{cashAllowed ? "Pay when you collect. Bring your code." : "Cash unlocks after 2 completed orders and WhatsApp verification."}</span>}</button>;
      })}</div><p className="mt-3 text-xs text-[var(--muted)]">Online payments are in mock mode until a gateway is selected.</p></fieldset>
      <label className="flex items-start gap-3 text-sm"><input required type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} className="mt-1 h-5 w-5 accent-[var(--primary-600)]" /><span>I agree to the <Link className="underline" href="/privacy">privacy notice</Link> and consent to using my details to fulfil this order.</span></label>
      {error && <p role="alert" className="rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]">{error}</p>}
      <button disabled={busy || !consent} className="btn btn-primary w-full">{busy ? "Placing your order…" : "Place order"}</button>
    </form></>
  );
}
