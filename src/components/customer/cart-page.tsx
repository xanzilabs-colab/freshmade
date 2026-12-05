"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { zar } from "@/lib/money";
import { CustomerSession, useCart } from "./cart-store";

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

  return (
    <><CustomerSession /><main className="mx-auto min-h-screen max-w-xl px-4 pb-40">
      <header className="flex h-14 items-center border-b border-[var(--line)]"><Link className="font-bold text-[var(--primary-700)]" href="/">← Keep shopping</Link></header>
      <h1 className="my-6 text-3xl font-black">Your cart</h1>
      {!lines.length ? <section className="card p-8 text-center"><div className="text-5xl">🛍️</div><h2 className="mt-4 text-xl font-bold">Your cart is waiting</h2><p className="mt-2 text-sm text-[var(--text-2)]">Add something delicious from a local shop.</p><Link className="btn btn-primary mt-5 w-full" href="/">Browse local food</Link></section> : <>
        {new Set(lines.map((line) => line.vendorId)).size > 1 && <div className="mb-4 rounded-2xl bg-[var(--warn-bg)] p-3 text-sm text-[var(--warn)]">Multiple shops may add an extra delivery stop fee.</div>}
        <div className="space-y-3">{lines.map((line) => <article key={line.productId} className="card flex items-center justify-between gap-3 p-4">
          <div className="min-w-0"><p className="text-xs font-bold text-[var(--primary-700)]">{line.vendorName}</p><h2 className="truncate font-bold">{line.name}</h2><p className="mt-1 text-sm text-[var(--text-2)]">{zar(line.priceCents)} each</p></div>
          <div className="flex items-center gap-2"><button className="btn btn-secondary h-10 min-w-10 px-2" onClick={() => setQty(line.productId, line.qty - 1)} aria-label={`Remove one ${line.name}`}>−</button><span className="w-5 text-center font-bold">{line.qty}</span><button className="btn btn-secondary h-10 min-w-10 px-2" onClick={() => setQty(line.productId, line.qty + 1)} aria-label={`Add one ${line.name}`}>+</button></div>
        </article>)}</div>
        <div className="card mt-5 space-y-3 p-4">
          <div className="flex justify-between"><span>Subtotal</span><strong>{zar(quote?.subtotalCents ?? subtotal)}</strong></div>
          {quote && <><div className="flex justify-between"><span>Promotions</span><strong className="text-[var(--success)]">−{zar(quote.discountCents)}</strong></div><div className="flex justify-between"><span>Delivery</span><strong>{zar(quote.deliveryFeeCents)}</strong></div><p className="text-xs text-[var(--muted)]">Driving distance by <a className="underline" href="https://project-osrm.org/" target="_blank" rel="noreferrer">OSRM</a> · © <a className="underline" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a> (ODbL)</p><div className="flex justify-between"><span>Service fee</span><strong>{zar(quote.serviceFeeCents)}</strong></div><div className="flex justify-between border-t border-[var(--line)] pt-3 text-lg font-bold"><span>Total</span><strong>{zar(quote.totalCents)}</strong></div></>}
          {quoting && <p className="text-xs text-[var(--muted)]">Checking prices, stock and delivery fees…</p>}
          {quoteError && <p role="status" className="rounded-xl bg-[var(--warn-bg)] p-3 text-sm text-[var(--warn)]">{quoteError}</p>}
          <p className="text-xs text-[var(--muted)]">Prices and stock are confirmed again when you pay.</p>
        </div>
        <button className="btn btn-primary mt-5 w-full" onClick={() => router.push("/checkout")}>Continue to checkout</button>
      </>}
    </main></>
  );
}
