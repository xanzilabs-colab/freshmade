"use client";

import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { zar } from "@/lib/money";
import { useCart } from "./cart-store";
import { CustomerHeader } from "./customer-header";
import { Loader } from "@/components/ui/loader";
import { optionSummary } from "@/lib/product-options";
import { isScheduledShopCart, isUnifiedShopCart } from "@/lib/shop-cart";
import { ShopFallbackImage } from "./shop-fallback-image";
import { SHOP_LOGO_PLACEHOLDER } from "@/lib/shop-image-placeholders";

type MinimumOrderViolation = { vendorId: string; businessName: string; subtotalCents: number; minimumOrderCents: number; shortfallCents: number };
type Quote = { subtotalCents: number; discountCents: number; deliveryFeeCents: number; serviceFeeCents: number; totalCents: number; minimumOrderViolations: MinimumOrderViolation[]; scheduledDeliveryAt?: string | null };
type CartFulfilment = "delivery" | "collection";
type ShopDetail = { id: string; businessName: string; logo: string | null; prepMinutes: number };

function scheduleTime(value: string) {
  return new Intl.DateTimeFormat("en-ZA", {
    timeZone: "Africa/Johannesburg",
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

export function CartPage() {
  const { lines, ready, setQty, remove, openOptions, setScheduledShop, setLineNote } = useCart();
  const router = useRouter();
  const [quote, setQuote] = useState<Quote | null>(null);
  const [shopDetails, setShopDetails] = useState<ShopDetail[]>([]);
  const [quoteFulfilment, setQuoteFulfilment] = useState<CartFulfilment>("delivery");
  const [quoteError, setQuoteError] = useState("");
  const [quoting, setQuoting] = useState(false);
  const [locationRevision, setLocationRevision] = useState(0);
  const [promoInput, setPromoInput] = useState("");
  const [promoCode, setPromoCode] = useState("");
  const [promoMessage, setPromoMessage] = useState("");
  const subtotal = lines.reduce((sum, line) => sum + line.qty * line.priceCents, 0);
  const unifiedShopOrder = isUnifiedShopCart(lines);
  const scheduledShopOrder = isScheduledShopCart(lines);

  useEffect(() => {
    const onLocationUpdated = () => setLocationRevision((revision) => revision + 1);
    window.addEventListener("freshmade:location-updated", onLocationUpdated);
    return () => window.removeEventListener("freshmade:location-updated", onLocationUpdated);
  }, []);

  useEffect(() => {
    try {
      const savedCode = localStorage.getItem("freshamade-discount-code") ?? "";
      setPromoInput(savedCode);
      setPromoCode(savedCode);
    } catch { /* Discount code entry remains available if browser storage is disabled. */ }
  }, []);

  useEffect(() => {
    let active = true;
    if (!lines.length) {
      setQuote(null);
      setShopDetails([]);
      setQuoteError("");
      setQuoting(false);
      setPromoMessage("");
      return () => { active = false; };
    }
    setQuoting(true);
    setQuote(null);
    setShopDetails([]);
    setQuoteError("");
    const requestQuote = async (fulfilment: CartFulfilment, lat?: number, lng?: number) => {
      const fetchQuote = async (scheduledShop: boolean) => {
        const response = await fetch("/api/cart/quote", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ lines: lines.map(({ productId, qty, optionIds }) => ({ productId, qty, optionIds })), fulfilment, scheduledShop, ...(promoCode ? { promoCode } : {}), ...(lat === undefined ? {} : { lat, lng }) }),
        });
        const result = await response.json() as Quote & { minimumOrderViolations?: MinimumOrderViolation[]; discountCode?: string | null; error?: string; code?: string };
        if (!response.ok) {
          throw Object.assign(new Error(result.error ?? "Could not confirm your cart."), { code: result.code });
        }
        return result;
      };
      try {
        let result: Awaited<ReturnType<typeof fetchQuote>>;
        if (unifiedShopOrder) {
          try {
            result = await fetchQuote(false);
            if (active && scheduledShopOrder) setScheduledShop(false);
          } catch (reason) {
            const code = reason instanceof Error && "code" in reason ? reason.code : null;
            if (code === "vendor_closed") {
              result = await fetchQuote(true);
              if (active) setScheduledShop(true);
            } else {
              if (active && scheduledShopOrder) setScheduledShop(false);
              throw reason;
            }
          }
        } else {
          result = await fetchQuote(false);
        }
        if (active) {
          setQuote({ ...result, minimumOrderViolations: result.minimumOrderViolations ?? [] });
          setQuoteFulfilment(fulfilment);
          setPromoMessage(result.discountCode ? `Discount code ${result.discountCode} applied.` : "");
        }
      } catch (reason) {
        if (active) {
          setQuote(null);
          setQuoteError(reason instanceof Error ? reason.message : "Could not confirm your cart.");
          if (promoCode) setPromoMessage("");
        }
      } finally {
        if (active) setQuoting(false);
      }
    };
    void fetch("/api/cart/fulfilment-options", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ productIds: [...new Set(lines.map((line) => line.productId))], scheduledShop: scheduledShopOrder }),
    }).then(async (response) => {
      const options = await response.json() as {
        supportsDelivery?: boolean;
        supportsCollection?: boolean;
        shopDetails?: ShopDetail[];
        error?: string;
      };
      if (!response.ok) throw new Error(options.error ?? "Could not check item fulfilment options.");
      const fulfilment = options.supportsDelivery ? "delivery" : options.supportsCollection ? "collection" : null;
      if (!fulfilment) throw new Error("No item in your cart supports delivery or collection. Update your cart to continue.");
      if (!active) return;
      setShopDetails(options.shopDetails ?? []);
      setQuoteFulfilment(fulfilment);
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
      setPromoMessage("");
    }).catch((reason: unknown) => {
      if (!active) return;
      setQuoting(false);
      setQuoteError(reason instanceof Error ? reason.message : "Could not confirm your cart.");
    });
    return () => { active = false; };
  }, [lines, locationRevision, promoCode, scheduledShopOrder, setScheduledShop, unifiedShopOrder]);

  const vendors = [...new Set(lines.map((line) => line.vendorName))];
  const representativeShop = shopDetails.find((shop) => shop.businessName === vendors[0]) ?? shopDetails[0];
  const orderSourceLabel = vendors.length === 1 ? vendors[0] : `${vendors.length} local shops`;
  const prepMinutes = shopDetails.length ? Math.max(...shopDetails.map((shop) => shop.prepMinutes)) : null;
  const prepLabel = prepMinutes === null
    ? "At checkout"
    : prepMinutes === 0
      ? "Ready now"
      : vendors.length > 1 ? `Up to ${prepMinutes} min` : `${prepMinutes} min`;
  const deliveryLabel = quote
    ? quoteFulfilment === "collection"
      ? "Collection"
      : quote.deliveryFeeCents ? zar(quote.deliveryFeeCents) : "Free"
    : quoteError.toLowerCase().includes("address") ? "Add address" : quoting ? "Checking…" : "At checkout";
  return <div className="customer-app cm-cart-page">
    <CustomerHeader />
    <main className="cm-page">
      <Link className="cm-page-back" href="/order"><span aria-hidden>{"<"}</span> Back</Link>
      <div className="cm-page-heading"><h1>Cart</h1></div>
      {!ready ? <Loader size={88} label="Loading your cart…" className="fm-loader--block" /> : !lines.length ? <section className="cm-empty-state">
        <span className="cm-empty-icon" aria-hidden>🛍️</span><h2>Your cart is waiting</h2>
        <p>Add something delicious from a local shop.</p>
        <Link className="cm-button" href="/order">Shop local food</Link>
      </section> : <section className="cm-cart-panel" aria-label="Your cart">
        {!unifiedShopOrder && <header className="cm-cart-heading">
          <div className="cm-cart-store">
            <span className="cm-cart-mark" aria-hidden>
              <ShopFallbackImage src={representativeShop?.logo} fallbackSrc={SHOP_LOGO_PLACEHOLDER} alt="" width={56} height={56} unoptimized />
            </span>
            <span><small>Your order from</small><h2>{orderSourceLabel}</h2></span>
          </div>
          {vendors.length > 1 && <p className="cm-cart-multi-warning">Delivery fees may include an extra stop.</p>}
        </header>}
        {scheduledShopOrder && <div className="cm-cart-warning" role="status">
          <strong>Order unavailable. Outside delivery hours.</strong>
          <p>{quote?.scheduledDeliveryAt
            ? `Schedule and pay to reserve your items. Estimated delivery from ${scheduleTime(quote.scheduledDeliveryAt)}.`
            : "Schedule and pay to reserve your items. Add your delivery address to see the estimated time."}</p>
        </div>}
        <div className="cm-cart-stats">
          <div>
            <i aria-hidden><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg></i>
            <b>{prepLabel}</b><small>Order preparation</small>
          </div>
          <div>
            <i aria-hidden><svg viewBox="0 0 24 24"><path d="M3 7h11v10H3zM14 10h4l3 3v4h-7z" /><circle cx="7.5" cy="18" r="1.5" /><circle cx="17.5" cy="18" r="1.5" /></svg></i>
            <b>{deliveryLabel}</b><small>{quoteFulfilment === "collection" ? "Collection" : "Delivery fee"}</small>
          </div>
        </div>
        <div className="cm-cart-items">
          {lines.map((line) => <article key={line.lineKey} className="cm-cart-line">
            <button type="button" className="cm-cart-line-edit" onClick={() => { if (!line.isFreshMarketListing) openOptions(line.productId, line.lineKey); }} disabled={line.isFreshMarketListing} aria-label={`Edit ${line.name} in your cart`}>
              <span className="cm-cart-thumb">
                {line.image ? <Image src={line.image} alt="" fill sizes="76px" unoptimized /> : <span aria-hidden>🍲</span>}
              </span>
              <span className="cm-cart-line-copy">
                {!unifiedShopOrder && vendors.length > 1 && <span className="cm-cart-vendor">{line.vendorName}</span>}<span className="cm-cart-line-name">{line.name}</span>
                {line.freshMarketAmount && <span className="cm-cart-options">{line.freshMarketAmount}</span>}
                {optionSummary(line.optionSnapshot) && <span className="cm-cart-options">{optionSummary(line.optionSnapshot)}</span>}
                <span className="cm-cart-unit">{zar(line.priceCents)} {line.freshMarketUnit === "kg" ? "per 0.5 kg" : "each"}</span>
                <strong className="cm-cart-line-total">{zar(line.qty * line.priceCents)}</strong>
              </span>
            </button>
              {line.isButchery && <label className="cm-cart-butcher-note">
                <span>Note to butcher <small>Optional, max 240 characters</small></span>
                <textarea value={line.noteToButcher ?? ""} maxLength={240} rows={2}
                  placeholder="e.g. Please trim the fat"
                  onChange={(event) => setLineNote(line.lineKey, event.target.value)} />
              </label>}
            <div className="cm-cart-actions">
              <div className="cm-quantity">
                <button type="button" disabled={line.qty <= 1} onClick={() => setQty(line.lineKey, line.qty - 1)} aria-label={`Remove one ${line.name}`}>−</button>
                <span>{line.freshMarketUnit === "kg" ? `${(line.qty * (line.freshMarketQtyScale ?? 1)).toFixed(1)} kg` : line.qty}</span>
                <button type="button" disabled={line.qty >= Math.min(50, line.freshMarketMaxQty ?? 50)} onClick={() => setQty(line.lineKey, line.qty + 1)} aria-label={`Add one ${line.name}`}>+</button>
              </div>
              <button type="button" className="cm-cart-remove" onClick={() => remove(line.lineKey)} aria-label={`Remove ${line.name} from cart`}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6m4-6v6M5 7l1 14h12l1-14M9 7V4h6v3" /></svg>
              </button>
            </div>
          </article>)}
<Link className="cm-continue-shopping" href="/order">
  <span className="cm-cart-circle-icon" aria-hidden><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" /></svg></span>
  <span className="cm-continue-label">{unifiedShopOrder ? "Add more products" : "Add more local food"}</span>
  <svg className="cm-continue-chevron" viewBox="0 0 24 24" aria-hidden><path d="M9 5l7 7-7 7" /></svg>
</Link>
        </div>
        <div className="cm-cart-fulfilment">
          <span className="cm-cart-info-icon" aria-hidden><svg viewBox="0 0 24 24"><path d="M12 21s7-5.3 7-12a7 7 0 0 0-14 0c0 6.7 7 12 7 12Z" /><circle cx="12" cy="9" r="2.5" /></svg></span>
          <div>
            <b>{quoteFulfilment === "collection" ? "Collection details" : "Delivery address"}</b>
            <p>{quoteFulfilment === "collection"
              ? unifiedShopOrder ? "Collection details are confirmed at checkout." : "Collection information is confirmed with the shop at checkout."
              : unifiedShopOrder ? "Delivery fees are calculated from your saved address." : "Delivery fees are calculated from your saved address and the shops in this order."}</p>
            {quoteError.toLowerCase().includes("address") && <Link className="cm-cart-address-link" href="/account/addresses">Add or choose an address</Link>}
          </div>
        </div>
       <form className="cm-cart-promo" onSubmit={(event) => {
  event.preventDefault();
  const code = promoInput.trim().toUpperCase();
  try {
    if (code) localStorage.setItem("freshamade-discount-code", code);
    else localStorage.removeItem("freshamade-discount-code");
    setPromoCode(code);
    setPromoMessage(code ? "Checking discount code…" : "");
  } catch {
    setQuoteError("This browser could not save your discount code. Please enable local storage and try again.");
  }
}}>
  <span className="cm-cart-info-icon" aria-hidden><svg viewBox="0 0 24 24"><path d="M20 13 13 20l-9-9V4h7l9 9Z" /><circle cx="8" cy="8" r="1" /></svg></span>
  <input
    value={promoInput}
    onChange={(event) => setPromoInput(event.target.value)}
    placeholder="Got a discount code?"
    aria-label="Discount code"
    autoComplete="off"
    autoCapitalize="characters"
  />
  <button type="submit">{promoCode ? "Update" : "Apply"}</button>
</form>
        {promoMessage && <p className="cm-summary-note" role="status">{promoMessage}</p>}
        {promoCode && <button className="cm-link-button" type="button" onClick={() => {
          try { localStorage.removeItem("freshamade-discount-code"); } catch { setQuoteError("Could not remove the saved discount code."); return; }
          setPromoCode("");
          setPromoInput("");
          setPromoMessage("");
          setQuoteError("");
        }}>Remove discount code {promoCode}</button>}
        <div className="cm-cart-summary">
          <h3>Order summary</h3>
          <div className="cm-summary-row"><span>Products</span><strong>{zar(quote?.subtotalCents ?? subtotal)}</strong></div>
          {quote && quote.discountCents > 0 && <div className="cm-summary-row cm-summary-row--saving"><span>Promotions</span><strong>−{zar(quote.discountCents)}</strong></div>}
          <div className="cm-cart-summary-rule" />
          <div className="cm-summary-row cm-summary-row--subtotal"><span>Subtotal</span><strong>{zar(quote ? quote.subtotalCents - quote.discountCents : subtotal)}</strong></div>
          <div className="cm-summary-row"><span>{quoteFulfilment === "collection" ? "Collection" : "Delivery"}</span><strong>{quote ? quoteFulfilment === "collection" || !quote.deliveryFeeCents ? "Free" : zar(quote.deliveryFeeCents) : quoting ? "Checking…" : "—"}</strong></div>
          <div className="cm-summary-row"><span>Service fee</span><strong>{quote ? zar(quote.serviceFeeCents) : quoting ? "Checking…" : "—"}</strong></div>
          <div className="cm-cart-summary-rule" />
          <div className="cm-summary-row cm-summary-total"><span>Total to pay</span><strong>{quote ? zar(quote.totalCents) : "—"}</strong></div>
          {quote && quote.discountCents > 0 && <div className="cm-cart-saved"><span className="cm-cart-info-icon" aria-hidden><svg viewBox="0 0 24 24"><path d="M20 13 13 20l-9-9V4h7l9 9Z" /><circle cx="8" cy="8" r="1" /></svg></span><span>You&apos;re saving <b>{zar(quote.discountCents)}</b> on this order</span></div>}
          {quote && quote.minimumOrderViolations.length > 0 && <div className="cm-cart-warning" role="alert">
            {quote.minimumOrderViolations.map((violation) => <p key={violation.vendorId}>{unifiedShopOrder
              ? `Add ${zar(violation.shortfallCents)} more to reach the ${zar(violation.minimumOrderCents)} minimum order.`
              : `Add ${zar(violation.shortfallCents)} more to ${violation.businessName} to reach its ${zar(violation.minimumOrderCents)} minimum order.`}</p>)}
          </div>}
          {quoting && <p className="cm-summary-note" role="status">Checking prices, stock and fulfilment options…</p>}
          {quoteError && <p role="alert" className="cm-cart-warning">{quoteError}</p>}
          <p className="cm-summary-note">Prices and stock are confirmed again at checkout.</p>
          <button className="cm-button cm-checkout-button" disabled={quoting || !quote || quote.minimumOrderViolations.length > 0 || Boolean(quoteError)} onClick={() => router.push("/checkout")}><span>Go to checkout</span><strong>{quote ? zar(quote.totalCents) : ""}</strong></button>
        </div>
      </section>}
    </main>
  </div>;
}
