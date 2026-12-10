"use client";

import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { zar } from "@/lib/money";
import { useCart } from "./cart-store";
import { CustomerHeader } from "./customer-header";
import { optionSummary } from "@/lib/product-options";

type Quote = { subtotalCents: number; discountCents: number; deliveryFeeCents: number; serviceFeeCents: number; totalCents: number };
type CartFulfilment = "delivery" | "collection";

export function CartPage() {
  const { lines, setQty, remove, openOptions } = useCart();
  const router = useRouter();
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteFulfilment, setQuoteFulfilment] = useState<CartFulfilment>("delivery");
  const [quoteError, setQuoteError] = useState("");
  const [quoting, setQuoting] = useState(false);
  const [locationRevision, setLocationRevision] = useState(0);
  const subtotal = lines.reduce((sum, line) => sum + line.qty * line.priceCents, 0);

  useEffect(() => {
    const onLocationUpdated = () => setLocationRevision((revision) => revision + 1);
    window.addEventListener("freshmade:location-updated", onLocationUpdated);
    return () => window.removeEventListener("freshmade:location-updated", onLocationUpdated);
  }, []);

  useEffect(() => {
    let active = true;
    if (!lines.length) {
      setQuote(null);
      setQuoteError("");
      setQuoting(false);
      return () => { active = false; };
    }
    setQuoting(true);
    setQuote(null);
    setQuoteError("");
    const requestQuote = async (fulfilment: CartFulfilment, lat?: number, lng?: number) => {
      try {
        const response = await fetch("/api/cart/quote", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ lines: lines.map(({ productId, qty, optionIds }) => ({ productId, qty, optionIds })), fulfilment, ...(lat === undefined ? {} : { lat, lng }) }),
        });
        const result = await response.json() as Quote & { error?: string };
        if (!response.ok) throw new Error(result.error ?? "Could not confirm your cart.");
        if (active) {
          setQuote(result);
          setQuoteFulfilment(fulfilment);
        }
      } catch (reason) {
        if (active) {
          setQuote(null);
          setQuoteError(reason instanceof Error ? reason.message : "Could not confirm your cart.");
        }
      } finally {
        if (active) setQuoting(false);
      }
    };
    void fetch("/api/cart/fulfilment-options", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ productIds: [...new Set(lines.map((line) => line.productId))] }),
    }).then(async (response) => {
      const options = await response.json() as { supportsDelivery?: boolean; supportsCollection?: boolean; error?: string };
      if (!response.ok) throw new Error(options.error ?? "Could not check item fulfilment options.");
      const fulfilment = options.supportsDelivery ? "delivery" : options.supportsCollection ? "collection" : null;
      if (!fulfilment) throw new Error("No item in your cart supports delivery or collection. Update your cart to continue.");
      if (fulfilment === "collection") {
        void requestQuote("collection");
        return;
      }
      try {
        const saved = localStorage.getItem("freshamade-location");
        if (saved) {
          const location = JSON.parse(saved) as { lat?: number; lng?: number };
          if (Number.isFinite(location.lat) && Number.isFinite(location.lng)) {
            void requestQuote("delivery", location.lat, location.lng);
            return;
          }
        }
      } catch {
        setQuoteError("Saved location could not be read. Set it again at checkout.");
      }
      setQuoting(false);
      setQuoteError("Choose a saved address to confirm your delivery fees.");
    }).catch((reason: unknown) => {
      if (!active) return;
      setQuoting(false);
      setQuoteError(reason instanceof Error ? reason.message : "Could not confirm your cart.");
    });
    return () => { active = false; };
  }, [lines, locationRevision]);

  const vendors = [...new Set(lines.map((line) => line.vendorName))];
  return <div className="customer-app cm-cart-page">
    <CustomerHeader />
    <main className="cm-page">
      <Link className="cm-page-back" href="/order"><span aria-hidden>←</span> Back</Link>
      <div className="cm-page-heading"><h1>Cart</h1></div>
      {!lines.length ? <section className="cm-empty-state">
        <span className="cm-empty-icon" aria-hidden>🛍️</span><h2>Your cart is waiting</h2>
        <p>Add something delicious from a local shop.</p>
        <Link className="cm-button" href="/order">Browse local food</Link>
      </section> : <section className="cm-cart-panel" aria-label="Your cart">
        <header className="cm-cart-heading">
          <div><small>Your order from</small><h2>{vendors.length === 1 ? vendors[0] : `${vendors.length} local shops`}</h2></div>
          {vendors.length > 1 && <p className="cm-cart-warning">Delivery fees may include an extra stop.</p>}
        </header>
        <div className="cm-cart-items">
          {lines.map((line) => <article key={line.lineKey} className="cm-cart-line">
            <button type="button" className="cm-cart-line-edit" onClick={() => openOptions(line.productId, line.lineKey)} aria-label={`Edit ${line.name} in your cart`}>
              <span className="cm-cart-thumb">
                {line.image ? <Image src={line.image} alt="" fill sizes="76px" unoptimized /> : <span aria-hidden>🍲</span>}
              </span>
              <span className="cm-cart-line-copy">
                {vendors.length > 1 && <span className="cm-cart-vendor">{line.vendorName}</span>}<span className="cm-cart-line-name">{line.name}</span>
                {optionSummary(line.optionSnapshot) && <span className="cm-cart-options">{optionSummary(line.optionSnapshot)}</span>}
                <span className="cm-cart-unit">{zar(line.priceCents)} each</span>
                <strong className="cm-cart-line-total">{zar(line.qty * line.priceCents)}</strong>
              </span>
            </button>
            <div className="cm-quantity">
              <button type="button" disabled={line.qty <= 1} onClick={() => setQty(line.lineKey, line.qty - 1)} aria-label={`Remove one ${line.name}`}>−</button>
              <span>{line.qty}</span>
              <button type="button" disabled={line.qty >= 50} onClick={() => setQty(line.lineKey, line.qty + 1)} aria-label={`Add one ${line.name}`}>+</button>
            </div>
            <button type="button" className="cm-cart-remove" onClick={() => remove(line.lineKey)} aria-label={`Remove ${line.name} from cart`}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6m4-6v6M5 7l1 14h12l1-14M9 7V4h6v3" /></svg>
            </button>
          </article>)}
          <Link className="cm-continue-shopping" href="/order"><span aria-hidden>＋</span> Add more local food</Link>
        </div>
        <div className="cm-cart-offers"><strong>Promotions</strong><span>Eligible shop offers are applied automatically.</span></div>
        <div className="cm-cart-summary">
          <div className="cm-summary-row"><span>Subtotal</span><strong>{zar(quote?.subtotalCents ?? subtotal)}</strong></div>
          {quote && <>
            {quote.discountCents > 0 && <div className="cm-summary-row cm-summary-row--saving"><span>Promotions</span><strong>−{zar(quote.discountCents)}</strong></div>}
            {quoteFulfilment === "delivery"
              ? <div className="cm-summary-row"><span>Delivery fee</span><strong>{quote.deliveryFeeCents ? zar(quote.deliveryFeeCents) : "Free"}</strong></div>
              : <div className="cm-summary-row"><span>Fulfilment</span><strong>Collection / pickup</strong></div>}
            <div className="cm-summary-row"><span>Service fee</span><strong>{zar(quote.serviceFeeCents)}</strong></div>
            <div className="cm-summary-row cm-summary-total"><span>Total</span><strong>{zar(quote.totalCents)}</strong></div>
          </>}
          {quoting && <p className="cm-summary-note" role="status">Checking prices, stock and fulfilment options…</p>}
          {quoteError && <p role="alert" className="cm-cart-warning">{quoteError} {quoteError.includes("address") && <Link className="cm-link-button" href="/account/addresses">Add or choose an address</Link>}</p>}
          <p className="cm-summary-note">Prices and stock are confirmed again at checkout.</p>
          <button className="cm-button cm-checkout-button" disabled={quoting || !quote || Boolean(quoteError)} onClick={() => router.push("/checkout")}>Go to checkout <span aria-hidden>→</span></button>
        </div>
      </section>}
    </main>
  </div>;
}
