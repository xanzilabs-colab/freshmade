"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useCart } from "./cart-store";
import { zar } from "@/lib/money";
import { optionSummary } from "@/lib/product-options";
import { ensureCustomerSession } from "@/lib/customer-session";
import { supabaseBrowser } from "@/lib/supabase/browser";

type MinimumOrderViolation = { vendorId: string; businessName: string; subtotalCents: number; minimumOrderCents: number; shortfallCents: number };

export function CheckoutForm() {
  const cart = useCart();
  const router = useRouter();
  const [fulfilment, setFulfilment] = useState<"delivery" | "collection">("delivery");
  const [fulfilmentOptions, setFulfilmentOptions] = useState<{ delivery: boolean; collection: boolean } | null>(null);
  const [fulfilmentOptionsError, setFulfilmentOptionsError] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<"card" | "eft" | "cash">("card");
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [email, setEmail] = useState("");
  const [landmark, setLandmark] = useState("");
  const [note, setNote] = useState("");
  const [discountCode, setDiscountCode] = useState("");
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState("");
  const [quoteError, setQuoteError] = useState("");
  const [quote, setQuote] = useState<{ subtotalCents: number; discountCents: number; deliveryFeeCents: number; serviceFeeCents: number; totalCents: number; minimumOrderViolations: MinimumOrderViolation[] } | null>(null);
  const [location, setLocation] = useState<{ lat: number; lng: number; label?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [cashAllowed, setCashAllowed] = useState(false);
  const [accountStatus, setAccountStatus] = useState<"checking" | "guest" | "saved" | "error">("checking");
  const [accountError, setAccountError] = useState("");
  const paymentOptions: ("card" | "eft" | "cash")[] = fulfilment === "collection" ? ["card", "eft", "cash"] : ["card", "eft"];
  const subtotalCents = cart.lines.reduce((sum, line) => sum + line.qty * line.priceCents, 0);

  useEffect(() => {
    try { setDiscountCode(localStorage.getItem("freshamade-discount-code") ?? ""); } catch { setDiscountCode(""); }
  }, []);

  useEffect(() => {
    let active = true;
    if (!cart.lines.length) {
      setFulfilmentOptions(null);
      setFulfilmentOptionsError("");
      return () => { active = false; };
    }
    setFulfilmentOptions(null);
    setFulfilmentOptionsError("");
    void fetch("/api/cart/fulfilment-options", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ productIds: [...new Set(cart.lines.map((line) => line.productId))] }),
    }).then(async (response) => {
      const result = await response.json() as { supportsDelivery?: boolean; supportsCollection?: boolean; ordersPaused?: boolean; capacityReached?: boolean; error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not check delivery and collection options.");
      const options = { delivery: Boolean(result.supportsDelivery), collection: Boolean(result.supportsCollection) };
      if (!options.delivery && !options.collection) {
        throw new Error(result.ordersPaused
          ? "A shop in your cart has paused new orders."
          : result.capacityReached
            ? "A shop in your cart has reached its active-order limit. Try again when an order is marked ready."
            : "The shop or shops in your cart currently offer neither delivery nor collection.");
      }
      if (active) {
        setFulfilmentOptions(options);
        setFulfilment((current) => options[current] ? current : options.delivery ? "delivery" : "collection");
      }
    }).catch((reason: unknown) => {
      if (active) setFulfilmentOptionsError(reason instanceof Error ? reason.message : "Could not check delivery and collection options.");
    });
    return () => { active = false; };
  }, [cart.lines]);

  useEffect(() => {
    let active = true;
    void ensureCustomerSession().then(async () => {
      const { data, error } = await supabaseBrowser().auth.getUser();
      if (error) throw error;
      if (!data.user) throw new Error("Could not verify your customer account.");
      if (active) setAccountStatus(data.user.is_anonymous ? "guest" : "saved");
    }).catch((reason: unknown) => {
      if (!active) return;
      setAccountError(reason instanceof Error ? reason.message : "Could not verify your customer account.");
      setAccountStatus("error");
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    function readLocation() {
      try {
        const saved = JSON.parse(localStorage.getItem("freshamade-location") ?? "null") as { lat?: number; lng?: number; label?: string } | null;
        if (saved && Number.isFinite(saved.lat) && Number.isFinite(saved.lng)) {
          setLocation({ lat: saved.lat as number, lng: saved.lng as number, label: saved.label });
        } else setLocation(null);
      } catch {
        setLocation(null);
      }
    }
    const onLocationUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{ lat: number; lng: number; label?: string }>).detail;
      if (Number.isFinite(detail?.lat) && Number.isFinite(detail?.lng)) {
        setLocation({ lat: detail.lat, lng: detail.lng, label: detail.label });
      } else readLocation();
    };
    readLocation();
    window.addEventListener("freshmade:location-updated", onLocationUpdated);
    return () => window.removeEventListener("freshmade:location-updated", onLocationUpdated);
  }, []);

  useEffect(() => {
    if (!cart.lines.length || !fulfilmentOptions) {
      setQuote(null);
      setQuoteError(fulfilmentOptionsError);
      return;
    }
    if (fulfilment === "delivery" && !location) {
      setQuote(null);
      setQuoteError("Choose a saved delivery address to check delivery fees.");
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      void fetch("/api/cart/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lines: cart.lines.map(({ productId, qty, optionIds }) => ({ productId, qty, optionIds })),
          fulfilment,
          ...(discountCode ? { promoCode: discountCode } : {}),
          ...(location ? { lat: location.lat, lng: location.lng } : {}),
          ...(fulfilment === "collection" && contactPhone.trim() ? { phone: contactPhone } : {}),
        }),
      }).then(async (response) => {
        const result = await response.json() as { subtotalCents?: number; discountCents?: number; deliveryFeeCents?: number; serviceFeeCents?: number; totalCents?: number; minimumOrderViolations?: MinimumOrderViolation[]; error?: string };
        if (!response.ok) throw new Error(result.error ?? "Could not confirm your order total.");
        if (active) {
          setQuote({
            subtotalCents: result.subtotalCents ?? subtotalCents,
            discountCents: result.discountCents ?? 0,
            deliveryFeeCents: result.deliveryFeeCents ?? 0,
            serviceFeeCents: result.serviceFeeCents ?? 0,
            totalCents: result.totalCents ?? subtotalCents,
            minimumOrderViolations: result.minimumOrderViolations ?? [],
          });
          setQuoteError("");
        }
      }).catch((reason: unknown) => {
        if (active) {
          setQuote(null);
          setQuoteError(reason instanceof Error ? reason.message : "Could not confirm your order total.");
        }
      });
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [cart.lines, contactPhone, discountCode, fulfilment, fulfilmentOptions, fulfilmentOptionsError, location, subtotalCents]);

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
        body: JSON.stringify({ lines: cart.lines.map(({ productId, qty, optionIds }) => ({ productId, qty, optionIds })), fulfilment: "collection", phone: contactPhone }),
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
    if (!fulfilmentOptions || !fulfilmentOptions[fulfilment]) {
      setError(fulfilmentOptionsError || "Choose an available delivery or collection option.");
      return;
    }
    if (quote?.minimumOrderViolations.length) {
      setError("Add the required items to your cart before placing this order.");
      return;
    }
    setBusy(true);
    try {
      await ensureCustomerSession();
      let coords: { lat: number; lng: number } | undefined;
      if (fulfilment === "delivery") {
        try {
        const saved = localStorage.getItem("freshamade-location");
        const savedLocation = saved ? JSON.parse(saved) as { lat?: number; lng?: number } : null;
        if (savedLocation && Number.isFinite(savedLocation.lat) && Number.isFinite(savedLocation.lng)) coords = { lat: savedLocation.lat!, lng: savedLocation.lng! };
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
          lines: cart.lines.map(({ productId, qty, optionIds }) => ({ productId, qty, optionIds })),
          fulfilment, paymentMethod, contactName, contactPhone, ...(paymentMethod !== "cash" && email ? { email } : {}), landmark, note, consent, ...coords,
          ...(discountCode ? { promoCode: discountCode } : {}),
          ref: typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("ref") : null,
        }),
      });
      const body = await response.json() as { error?: string; orderIds?: string[]; groupId?: string; redirectUrl?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not place your order.");
      if (body.redirectUrl) {
        window.location.assign(body.redirectUrl);
        return;
      }
      cart.clear();
      try { localStorage.removeItem("freshamade-discount-code"); } catch { /* The placed order is complete even if local storage is unavailable. */ }
      if (body.orderIds?.[0]) router.push(`/orders/${body.orderIds[0]}`);
      else if (body.groupId) router.push(`/orders?paid=${body.groupId}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not place your order.");
    } finally {
      setBusy(false);
    }
  }

  if (!cart.lines.length) return <section className="card p-8 text-center"><h2 className="text-xl font-bold">Your cart is empty</h2><Link className="btn btn-primary mt-4 w-full" href="/order">Find local food</Link></section>;
  if (accountStatus !== "saved") return <section className="cm-settings-card cm-settings-form" aria-live="polite">
    {accountStatus === "checking" ? <>
      <h2>Checking your account…</h2>
      <p className="cm-settings-note">Your cart will stay here while we confirm how to save your order.</p>
    </> : <>
      <h2>{accountStatus === "guest" ? "Save your account before checkout" : "Switch to a customer account"}</h2>
      <p className="cm-settings-note">
        {accountStatus === "guest"
          ? "This browser is using a guest session. If that session is lost, you may lose access to your order history. Link Google to this guest account or sign in with your verified WhatsApp number before placing the order."
          : accountError || "You are signed in to another FreshMade app. Switch accounts before placing a customer order."}
      </p>
      <Link className="cm-button" href={accountStatus === "guest" ? "/account/sign-in?preserve=guest" : "/account/sign-in"}>Save account and continue</Link>
      <p className="cm-settings-note">Your cart is saved on this device and will be here when you return.</p>
    </>}
  </section>;
  return (
    <form onSubmit={submit} className="cm-checkout-form">
      <div className="cm-checkout-layout">
        <div className="cm-checkout-fields">
          <fieldset className="cm-checkout-section">
            <legend>How would you like your order?</legend>
            <div className="cm-choice-grid" aria-label="Fulfilment method">
              {(["delivery", "collection"] as const).map((value) => <button
                type="button"
                key={value}
                aria-pressed={fulfilment === value}
                disabled={!fulfilmentOptions || !fulfilmentOptions[value] || busy}
                onClick={() => { setFulfilment(value); if (value === "delivery" && paymentMethod === "cash") setPaymentMethod("card"); }}
                className={`cm-choice ${fulfilment === value ? "is-selected" : ""} ${fulfilmentOptions && !fulfilmentOptions[value] ? "is-unavailable" : ""}`}
              >
                <span className="cm-choice-icon" aria-hidden>{value === "delivery" ? "⌖" : "⌂"}</span>
                <span><strong>{value === "delivery" ? "Delivery" : "Collection / pickup"}</strong><small>{fulfilmentOptions && !fulfilmentOptions[value] ? "Not available for every shop in your cart" : value === "delivery" ? "Delivered to your address" : "Pick up from the shop"}</small></span>
              </button>)}
            </div>
            {fulfilmentOptionsError && <p className="cm-cart-warning" role="alert">{fulfilmentOptionsError}</p>}
            <div className="mt-4"><h2 className="text-sm font-bold">Your details</h2></div>
            <label className="cm-form-field">Full name<input required minLength={2} maxLength={60} className="cm-input" value={contactName} onChange={(event) => setContactName(event.target.value)} autoComplete="name" placeholder="Your full name" /></label>
            <label className="cm-form-field">WhatsApp number<input required className="cm-input" value={contactPhone} onChange={(event) => setContactPhone(event.target.value)} placeholder="e.g. 082 123 4567" inputMode="tel" autoComplete="tel" /></label>
            {paymentMethod !== "cash" && <label className="cm-form-field">Email for your payment receipt<input className="cm-input" required type="email" autoComplete="email" maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" /></label>}
            {fulfilment === "delivery" && <>
              <button type="button" className="cm-checkout-address" onClick={() => window.dispatchEvent(new CustomEvent("freshmade:open-addresses"))}>
                <span className="cm-checkout-address-icon" aria-hidden>⌖</span>
                <span><strong>{location?.label || "Choose a delivery address"}</strong><small>{location ? "Saved location for delivery fees" : "Choose or search for your address"}</small></span>
                <span className="cm-checkout-address-change">Change</span>
              </button>
              <p className="cm-checkout-hint">Searching for an address lets us calculate your delivery fee and route.</p>
              <label className="cm-form-field">Gate, landmark or directions<input required maxLength={200} className="cm-input" value={landmark} onChange={(event) => setLandmark(event.target.value)} placeholder="e.g. Blue gate opposite the clinic" /></label>
              <label className="cm-form-field">Note for the driver <span>Optional</span><textarea className="cm-input" value={note} onChange={(event) => setNote(event.target.value)} maxLength={300} rows={2} placeholder="Gate colour, call on arrival…" /></label>
            </>}
          </fieldset>
          <fieldset className="cm-checkout-section"><legend>Delivery time</legend><div className="cm-checkout-standard"><strong>Standard</strong><span>Timing is confirmed by the shop after your order is accepted.</span></div></fieldset>
          <fieldset className="cm-checkout-section"><legend>Payment</legend><div className="cm-payment-grid">{paymentOptions.map((value) => {
            const disabled = value === "cash" && !cashAllowed;
            const title = value === "eft" ? "Instant EFT" : value === "cash" ? "Cash at the vendor" : "Card";
            const description = value === "cash"
              ? cashAllowed ? "Pay in person when you collect your order." : "Available after two completed orders and WhatsApp verification."
              : value === "eft" ? "Pay securely from your bank account." : "Pay securely with your card.";
            return <button type="button" key={value} disabled={disabled} aria-pressed={paymentMethod === value} onClick={() => setPaymentMethod(value)} className={`cm-payment-option ${paymentMethod === value ? "is-selected" : ""}`}>
              <span className="cm-payment-copy"><strong>{title}</strong><small>{description}</small></span>
              <i className="cm-payment-radio" aria-hidden="true" />
            </button>;
          })}</div><p className="mt-3 text-xs text-[var(--muted)]">Card and EFT payments continue through secure checkout.</p></fieldset>
        </div>
        <aside className="cm-checkout-summary">
          <h2>Order summary</h2>
          <p className="cm-summary-shop">{cart.lines[0]?.vendorName}</p>
          {cart.lines.map((line) => <div key={line.lineKey} className="cm-summary-row"><span>{line.qty} × {line.name}{optionSummary(line.optionSnapshot) && <small className="cm-summary-options">{optionSummary(line.optionSnapshot)}</small>}</span><strong>{zar(line.qty * line.priceCents)}</strong></div>)}
          <div className="cm-summary-row"><span>Subtotal</span><strong>{zar(quote?.subtotalCents ?? subtotalCents)}</strong></div>
          {quote && <>
            {quote.discountCents > 0 && <div className="cm-summary-row cm-summary-row--saving"><span>Promotions</span><strong>−{zar(quote.discountCents)}</strong></div>}
            {fulfilment === "delivery" && <div className="cm-summary-row"><span>Delivery fee</span><strong>{quote.deliveryFeeCents ? zar(quote.deliveryFeeCents) : "Free"}</strong></div>}
            <div className="cm-summary-row"><span>Service fee</span><strong>{zar(quote.serviceFeeCents)}</strong></div>
            <div className="cm-summary-row cm-summary-total"><span>Total</span><strong>{zar(quote.totalCents)}</strong></div>
          </>}
          {quoteError && <p className="cm-cart-warning" role="status">{quoteError}</p>}
          {quote && quote.minimumOrderViolations.length > 0 && <div className="cm-cart-warning" role="alert">
            {quote.minimumOrderViolations.map((violation) => <p key={violation.vendorId}>Add {zar(violation.shortfallCents)} more to {violation.businessName} to reach its {zar(violation.minimumOrderCents)} minimum order.</p>)}
          </div>}
          {!quoteError && !quote && <p className="cm-summary-note">Checking prices, stock{fulfilment === "delivery" ? " and delivery fees" : ""}…</p>}
          <label className="cm-consent"><input required type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} /><span>I agree to the <Link href="/privacy">privacy notice</Link> and consent to using my details to fulfil this order.</span></label>
          {error && <p role="alert" className="cm-form-error">{error}</p>}
          <button aria-busy={busy} disabled={busy || !consent || !quote || quote.minimumOrderViolations.length > 0 || Boolean(quoteError)} className="cm-button cm-checkout-button cm-checkout-desktop-submit">{busy ? "Placing your order…" : "Place order"} <span aria-hidden>→</span></button>
        </aside>
      </div>
      <div className="cm-checkout-mobile-bar"><button type="submit" className="cm-button" aria-busy={busy} disabled={busy || !consent || !quote || quote.minimumOrderViolations.length > 0 || Boolean(quoteError)}><span>{busy ? "Placing order…" : "Place order"}</span><strong>{quote ? zar(quote.totalCents) : "Price at checkout"}</strong></button></div>
    </form>
  );
}
