"use client";

import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import { shopVisibilityPriceCents } from "@/lib/shop-visibility-pricing";
import { displayProductName } from "@/lib/product-display";

type VisibilityType = "featured_store_card" | "sponsored_product" | "sponsored_collection";
type Duration = "1" | "2" | "3" | "5" | "7" | "custom";
type Pricing = { type: VisibilityType; duration_days: number | null; price_cents: number; is_active: boolean };
type Discount = { type: VisibilityType; discount_from_days: number; discount_percent: number; is_active: boolean };
type PreviewProduct = { id: string; name: string; priceCents: number; image: string | null };
type Preview = {
  businessName: string;
  cover: string | null;
  logo: string | null;
  topItems: PreviewProduct[];
  products: PreviewProduct[];
};
type Booking = {
  id: string;
  type: VisibilityType;
  product_id: string | null;
  duration_days: number;
  price_cents: number;
  payment_method: string;
  payment_status: string;
  status: string;
  starts_at: string | null;
  ends_at: string | null;
};

const TYPES: { value: VisibilityType; label: string; detail: string }[] = [
  { value: "featured_store_card", label: "Featured store card", detail: "Featured stores, Food near you and All stores" },
  { value: "sponsored_product", label: "Sponsored product", detail: "Choose an item for Popular and any matching category sections" },
  { value: "sponsored_collection", label: "Sponsored collection", detail: "A platform-curated collection on Home" },
];

const DURATIONS: { value: Duration; label: string }[] = [
  { value: "1", label: "1 day" },
  { value: "2", label: "2 days" },
  { value: "3", label: "3 days" },
  { value: "5", label: "5 days · bundle" },
  { value: "7", label: "7 days · bundle" },
  { value: "custom", label: "Custom · 8+ days" },
];

function formatPrice(cents: number) {
  return `R${(cents / 100).toFixed(2)}`;
}

function bookingStatus(status: string) {
  if (status === "pending_review") return "Awaiting admin approval";
  if (status === "pending_payment") return "Payment pending";
  if (status === "active") return "Live";
  return status.replaceAll("_", " ");
}

export function ShopVisibilityBuilder() {
  const [pricing, setPricing] = useState<Pricing[]>([]);
  const [discounts, setDiscounts] = useState<Discount[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [available, setAvailable] = useState(0);
  const [type, setType] = useState<VisibilityType>("featured_store_card");
  const [selectedProductId, setSelectedProductId] = useState("");
  const [duration, setDuration] = useState<Duration>("1");
  const [customDays, setCustomDays] = useState(8);
  const [paymentMethod, setPaymentMethod] = useState<"earnings" | "paystack">("earnings");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function load() {
    const visibilityResponse = await fetch("/api/vendor/shop-visibility", { cache: "no-store" });
    const visibilityBody = await visibilityResponse.json() as {
      pricing?: Pricing[];
      discounts?: Discount[];
      bookings?: Booking[];
      preview?: Preview;
      availableForRequest?: number;
      error?: string;
    };
    if (!visibilityResponse.ok) throw new Error(visibilityBody.error ?? "Could not load shop visibility.");
    setPricing(visibilityBody.pricing ?? []);
    setDiscounts(visibilityBody.discounts ?? []);
    setBookings(visibilityBody.bookings ?? []);
    setPreview(visibilityBody.preview ?? null);
    setSelectedProductId((current) => {
      const products = visibilityBody.preview?.products ?? [];
      return products.some((product) => product.id === current) ? current : products[0]?.id ?? "";
    });
    setAvailable(Number(visibilityBody.availableForRequest ?? 0));
  }

  useEffect(() => {
    void load().catch((reason) => setError(reason instanceof Error ? reason.message : "Could not load shop visibility."));
  }, []);

  useEffect(() => {
    const refresh = () => {
      void load().catch((reason) => setError(reason instanceof Error ? reason.message : "Could not refresh shop visibility."));
    };
    window.addEventListener("fetcha:shop-visibility-updated", refresh);
    return () => window.removeEventListener("fetcha:shop-visibility-updated", refresh);
  }, []);

  const days = duration === "custom" ? customDays : Number(duration);
  const priceCents = useMemo(() => shopVisibilityPriceCents(pricing, discounts, type, days), [days, discounts, pricing, type]);
  const perDayPrice = pricing.find((row) => row.type === type && row.duration_days === 1 && row.is_active)?.price_cents;
  const selectedType = TYPES.find((item) => item.value === type)!;
  const selectedProduct = preview?.products.find((product) => product.id === selectedProductId) ?? null;

  async function submit() {
    if (!priceCents || priceCents <= 0) return;
    if (type === "sponsored_product" && !selectedProductId) {
      setError("Choose a product to sponsor.");
      return;
    }
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/vendor/shop-visibility", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type, durationDays: days, paymentMethod, ...(type === "sponsored_product" ? { productId: selectedProductId } : {}) }),
      });
      const body = await response.json() as { error?: string; redirectUrl?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not book shop visibility.");
      if (body.redirectUrl) {
        window.location.assign(body.redirectUrl);
        return;
      }
      setMessage("Payment confirmed. Your booking is awaiting admin review; its duration starts when it is approved.");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not book shop visibility.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="grid gap-6" aria-label="Shop visibility booking">
    {error && <p role="alert" className="rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]">{error}</p>}
    {message && <p role="status" className="rounded-xl bg-[var(--success-bg)] p-3 text-sm text-[var(--success)]">{message}</p>}
    <div>
      <h2 className="text-xl font-black">Choose visibility</h2>
      <p className="mt-1 text-sm text-[var(--text-2)]">We use your existing shop profile and listings. No artwork or copywriting is needed.</p>
    </div>
    <div className="grid gap-3 md:grid-cols-3">
      {TYPES.map((option) => {
        const oneDay = pricing.find((row) => row.type === option.value && row.duration_days === 1 && row.is_active)?.price_cents;
        return <button key={option.value} type="button" aria-pressed={type === option.value}
          className={`card p-4 text-left ${type === option.value ? "ring-2 ring-[var(--brand)]" : ""}`}
          onClick={() => setType(option.value)}>
          <strong className="block font-black">{option.label}</strong>
          <span className="mt-1 block text-sm text-[var(--text-2)]">{option.detail}</span>
          <span className="mt-3 block font-bold">{oneDay ? `From ${formatPrice(oneDay)} per day` : "Not currently available"}</span>
        </button>;
      })}
    </div>

    <div className="card grid gap-4 p-4 md:grid-cols-[minmax(0,1.3fr)_minmax(260px,1fr)]">
      <div>
        <h3 className="font-black">Live preview · {selectedType.label}</h3>
        {!preview?.cover && type === "featured_store_card" && <p className="mt-2 text-sm text-[var(--text-2)]">No cover image is set. The preview uses the platform placeholder.</p>}
        {preview && type === "featured_store_card" && <article className="cm-vendor-card cm-vendor-card--featured mt-3">
          <div className="cm-vendor-photo cm-featured-cover">
            {preview.cover
              ? <Image src={preview.cover} alt="" fill sizes="320px" unoptimized />
              : <Image src="/assets/categories/Plates.webp" alt="" fill sizes="320px" unoptimized />}
            <span className="cm-featured-scrim" aria-hidden="true" />
            <span className="cm-featured-status"><i />Sponsored</span>
            <span className="cm-featured-identity">
              {preview.logo ? <Image src={preview.logo} alt="" width={40} height={40} unoptimized className="cm-featured-logo" /> : <span className="cm-featured-logo cm-featured-initials">{preview.businessName.slice(0, 1).toUpperCase()}</span>}
              <span className="cm-featured-title"><strong>{preview.businessName}</strong><small>Local shop</small></span>
            </span>
          </div>
          {preview.topItems.length > 0 && <div className="cm-featured-items">
            {preview.topItems.map((item) => <span key={item.id} className="cm-featured-item">
              <span className="cm-featured-item-image">{item.image && <Image src={item.image} alt="" fill sizes="92px" unoptimized />}</span>
              <b>{displayProductName(item.name)}</b><strong>{formatPrice(item.priceCents)}</strong>
            </span>)}
          </div>}
          {preview.topItems.length < 3 && <p className="p-3 text-xs text-[var(--text-2)]">Only {preview.topItems.length} listed {preview.topItems.length === 1 ? "item is" : "items are"} available for the preview.</p>}
        </article>}
        {preview && type === "sponsored_product" && selectedProduct && <article className="cm-dish-card mt-3">
          <div className="cm-dish-image">
            {selectedProduct.image && <Image src={selectedProduct.image} alt="" fill sizes="220px" unoptimized />}
            <span className="cm-ad-sponsored-label">Sponsored</span>
          </div>
          <strong>{displayProductName(selectedProduct.name)}</strong>
          <span>{formatPrice(selectedProduct.priceCents)} · {preview.businessName}</span>
        </article>}
        {type === "sponsored_product" && !selectedProduct && <p className="mt-2 text-sm text-[var(--text-2)]">Add an available, in-stock product to your shop before booking sponsored visibility.</p>}
        {type === "sponsored_collection" && <div className="mt-3 rounded-2xl bg-[var(--bg)] p-5">
          <span className="cm-ad-sponsored-label">Sponsored collection</span>
          <h4 className="mt-3 font-black">Weekend local picks</h4>
          <p className="mt-1 text-sm text-[var(--text-2)]">The platform selects in-stock products that fit the collection theme.</p>
        </div>}
      </div>

      <div className="grid content-start gap-4">
        {type === "sponsored_product" && <label className="grid gap-2 text-sm font-bold">Product to sponsor
          <select className="rounded-xl border border-[var(--line)] bg-white p-3" value={selectedProductId} onChange={(event) => setSelectedProductId(event.target.value)} disabled={!preview?.products.length}>
            {!preview?.products.length && <option value="">No available products</option>}
            {preview?.products.map((product) => <option key={product.id} value={product.id}>{displayProductName(product.name)} · {formatPrice(product.priceCents)}</option>)}
          </select>
        </label>}
        <label className="grid gap-2 text-sm font-bold">Duration
          <select className="rounded-xl border border-[var(--line)] bg-white p-3" value={duration} onChange={(event) => setDuration(event.target.value as Duration)}>
            {DURATIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </label>
        {duration === "custom" && <label className="grid gap-2 text-sm font-bold">Number of days
          <input className="rounded-xl border border-[var(--line)] bg-white p-3" type="number" min={8} max={365} value={customDays}
            onChange={(event) => setCustomDays(Math.max(8, Math.min(365, Number(event.target.value) || 8)))} />
        </label>}
        <div className="rounded-xl bg-[var(--bg)] p-4">
          <span className="text-sm text-[var(--text-2)]">Total</span>
          <strong className="mt-1 block text-2xl">{priceCents ? formatPrice(priceCents) : "Not available"}</strong>
          {duration === "custom" && discounts.some((tier) => tier.type === type && tier.is_active && tier.discount_from_days <= days)
            && <small className="text-[var(--text-2)]">Custom-day discount included</small>}
        </div>
        <p className="text-sm text-[var(--text-2)]">Available earnings: {formatPrice(Math.round(available * 100))}</p>
        <div className="grid gap-2">
          <button type="button" className="btn btn-secondary" aria-pressed={paymentMethod === "earnings"} onClick={() => setPaymentMethod("earnings")}>Pay with earnings</button>
          <button type="button" className="btn btn-secondary" aria-pressed={paymentMethod === "paystack"} onClick={() => setPaymentMethod("paystack")}>Pay online</button>
        </div>
        <button type="button" className="btn btn-primary" disabled={busy || !priceCents || (type === "sponsored_product" && !selectedProductId) || (paymentMethod === "earnings" && Math.round(available * 100) < (priceCents ?? 0))}
          onClick={() => void submit()}>{busy ? "Submitting…" : `Book ${formatPrice(priceCents ?? 0)}`}</button>
        {perDayPrice && <small className="text-[var(--text-2)]">Standard daily rate: {formatPrice(perDayPrice)}. Bundles and eligible discounts are applied automatically.</small>}
      </div>
    </div>

    <div>
      <h3 className="mb-3 text-lg font-black">Your visibility bookings</h3>
      <p className="mb-3 text-sm text-[var(--text-2)]">Paid bookings appear to customers after admin approval. The booking period starts when approved.</p>
      {bookings.length ? <div className="grid gap-3">{bookings.map((booking) => <article key={booking.id} className="card flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <strong>{TYPES.find((item) => item.value === booking.type)?.label ?? booking.type}</strong>
          <p className="text-sm text-[var(--text-2)]">{booking.duration_days} days · {formatPrice(booking.price_cents)} · {bookingStatus(booking.status)}</p>
          {booking.type === "sponsored_product" && <p className="text-xs text-[var(--text-2)]">Product: {preview?.products.find((product) => product.id === booking.product_id)?.name ?? "Previously selected item"}</p>}
        </div>
        {booking.starts_at && <small>Ends {booking.ends_at ? new Date(booking.ends_at).toLocaleString() : "when approved"}</small>}
      </article>)}</div> : <p className="card p-4 text-[var(--text-2)]">No shop visibility bookings yet.</p>}
    </div>
  </section>;
}
