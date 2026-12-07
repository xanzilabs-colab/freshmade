"use client";

import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { zar } from "@/lib/money";
import { useCart } from "./cart-store";
import { CustomerHeader } from "./customer-header";

type Quote = { subtotalCents: number; discountCents: number; deliveryFeeCents: number; serviceFeeCents: number; totalCents: number };

export function CartPage() {
  const { lines, setQty } = useCart();
  const router = useRouter();
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteError, setQuoteError] = useState("");
  const [quoting, setQuoting] = useState(false);
  const subtotal = lines.reduce((sum, line) => sum + line.qty * line.priceCents, 0);

  useEffect(() => {
    let active = true;
    if (!lines.length) {
      setQuote(null);
      setQuoteError("");
      return () => { active = false; };
    }
    setQuoting(true);
    setQuoteError("");
    const requestQuote = async (lat?: number, lng?: number) => {
      try {
        const response = await fetch("/api/cart/quote", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ lines: lines.map(({ productId, qty }) => ({ productId, qty })), fulfilment: "delivery", ...(lat === undefined ? {} : { lat, lng }) }),
        });
        const result = await response.json() as Quote & { error?: string };
        if (!response.ok) throw new Error(result.error ?? "Could not confirm your cart.");
        if (active) setQuote(result);
      } catch (reason) {
        if (active) {
          setQuote(null);
          setQuoteError(reason instanceof Error ? reason.message : "Could not confirm your cart.");
        }
      } finally {
        if (active) setQuoting(false);
      }
    };
    try {
      const saved = localStorage.getItem("freshamade-location");
      if (saved) {
        const location = JSON.parse(saved) as { lat?: number; lng?: number };
        if (Number.isFinite(location.lat) && Number.isFinite(location.lng)) {
          void requestQuote(location.lat, location.lng);
          return () => { active = false; };
        }
      }
    } catch {
      setQuoteError("Saved location could not be read. Set it again at checkout.");
    }
    if (!navigator.geolocation) {
      setQuoting(false);
      setQuoteError("Add a delivery location at checkout to confirm fees.");
    } else {
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => {
          try { localStorage.setItem("freshamade-location", JSON.stringify({ lat: coords.latitude, lng: coords.longitude })); } catch { /* Location storage is optional. */ }
          void requestQuote(coords.latitude, coords.longitude);
        },
        () => {
          if (active) {
            setQuoting(false);
            setQuoteError("Add a delivery location at checkout to confirm fees.");
          }
        },
        { timeout: 8000, maximumAge: 300000 },
      );
    }
    return () => { active = false; };
  }, [lines]);

  return <div className="customer-app cm-cart-page">
    <CustomerHeader backHref="/order" backLabel="Keep shopping" />
    <main className="cm-page">
      <div className="cm-page-heading"><p className="cm-eyebrow">YOUR ORDER</p><h1>Your cart</h1></div>
      {!lines.length ? <section className="cm-empty-state">
        <span className="cm-empty-icon" aria-hidden>🛍️</span><h2>Your cart is waiting</h2>
        <p>Add something delicious from a local shop.</p>
        <Link className="cm-button" href="/order">Browse local food</Link>
      </section> : <div className="cm-cart-layout">
        <section className="cm-cart-items" aria-label="Items in your cart">
          {new Set(lines.map((line) => line.vendorId)).size > 1 && <p className="cm-cart-warning">Your order includes more than one shop. Delivery fees may include an extra stop.</p>}
          {lines.map((line) => <article key={line.productId} className="cm-cart-line">
            <div className="cm-cart-thumb">
              {line.image ? <Image src={line.image} alt="" fill sizes="76px" unoptimized /> : <span aria-hidden>🍲</span>}
            </div>
            <div className="cm-cart-line-copy">
              <span className="cm-cart-vendor">{line.vendorName}</span><h2>{line.name}</h2>
              <span className="cm-cart-unit">{zar(line.priceCents)} each</span>
            </div>
            <div className="cm-quantity">
              <button type="button" onClick={() => setQty(line.productId, line.qty - 1)} aria-label={`Remove one ${line.name}`}>−</button>
              <span>{line.qty}</span>
              <button type="button" onClick={() => setQty(line.productId, line.qty + 1)} aria-label={`Add one ${line.name}`}>+</button>
            </div>
          </article>)}
          <Link className="cm-continue-shopping" href="/order"><span aria-hidden>＋</span> Add more local food</Link>
        </section>
        <section className="cm-summary-card">
          <h2>Order summary</h2>
          <div className="cm-summary-row"><span>Subtotal</span><strong>{zar(quote?.subtotalCents ?? subtotal)}</strong></div>
          {quote && <>
            <div className="cm-summary-row cm-summary-row--saving"><span>Promotions</span><strong>−{zar(quote.discountCents)}</strong></div>
            <div className="cm-summary-row"><span>Delivery</span><strong>{zar(quote.deliveryFeeCents)}</strong></div>
            <p className="cm-map-attribution">Driving distance by <a href="https://project-osrm.org/" target="_blank" rel="noreferrer">OSRM</a> · © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a></p>
            <div className="cm-summary-row"><span>Service fee</span><strong>{zar(quote.serviceFeeCents)}</strong></div>
            <div className="cm-summary-row cm-summary-total"><span>Total</span><strong>{zar(quote.totalCents)}</strong></div>
          </>}
          {quoting && <p className="cm-summary-note">Checking prices, stock and delivery fees…</p>}
          {quoteError && <p role="status" className="cm-cart-warning">{quoteError}</p>}
          <p className="cm-summary-note">Prices and stock are confirmed again when you pay.</p>
          <button className="cm-button cm-checkout-button" onClick={() => router.push("/checkout")}>Continue to checkout <span aria-hidden>→</span></button>
        </section>
      </div>}
    </main>
  </div>;
}
