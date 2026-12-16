"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { zar } from "@/lib/money";
import { Loader } from "@/components/ui/loader";
import { resolveProductOptions, type ProductOptionGroup } from "@/lib/product-options";
import { cachedFetch } from "@/lib/client-read-cache";
import type { AddCartLine, CartLine } from "./cart-store";
import { HighVolumeNotice } from "./high-volume-notice";

type ItemDetails = {
  product: {
    id: string;
    name: string;
    description: string | null;
    menuCategory: string | null;
    priceCents: number;
    isAvailable: boolean;
    trackStock: boolean;
    stockCount: number | null;
    readyNow: boolean;
    prepMinutes: number;
    availableForDelivery: boolean;
    availableForCollection: boolean;
    image: string | null;
    images: string[];
  };
  vendor: {
    id: string;
    slug: string;
    businessName: string;
    logo: string | null;
    prepMinutes: number;
    acceptsDelivery: boolean;
    acceptsCollection: boolean;
    ordersPaused: boolean;
    highVolume: boolean;
    capacityReached: boolean;
  };
  isOpen: boolean;
  reviewSummary: { averageRating: number; reviewCount: number };
  recentReviews: { rating: number; body: string; created_at: string }[];
  optionGroups: ProductOptionGroup[];
  recommendedProducts?: {
    id: string;
    name: string;
    priceCents: number;
    image: string;
    availableForDelivery: boolean;
    availableForCollection: boolean;
  }[];
  warnings?: string[];
};

export function CustomerItemOptionsSheet({
  productId,
  lines,
  add,
  editingLine,
  replace,
  onClose,
}: {
  productId: string;
  lines: CartLine[];
  add: (line: AddCartLine) => void;
  editingLine?: CartLine;
  replace: (lineKey: string, line: AddCartLine) => void;
  onClose: () => void;
}) {
  const [details, setDetails] = useState<ItemDetails | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectedRecommendationIds, setSelectedRecommendationIds] = useState<string[]>([]);
  const [quantity, setQuantity] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [galleryIndex, setGalleryIndex] = useState(0);
  const [showReviews, setShowReviews] = useState(false);
  const [failedVendorLogo, setFailedVendorLogo] = useState<string | null>(null);
  const [deliveryFeeLabel, setDeliveryFeeLabel] = useState("Add address");
  const galleryRef = useRef<HTMLDivElement>(null);
  const deliveryFeeRequestKey = useRef("");
  const isMounted = useRef(false);
  const pathname = usePathname();
  const sheetPathname = useRef(pathname);

  useEffect(() => {
    let active = true;
    setDetails(null);
    setSelectedIds([]);
    setSelectedRecommendationIds([]);
    setQuantity(editingLine?.qty ?? 1);
    setGalleryIndex(0);
    setShowReviews(false);
    setFailedVendorLogo(null);
    setDeliveryFeeLabel("Add address");
    deliveryFeeRequestKey.current = "";
    setLoading(true);
    setError("");
    cachedFetch(`/api/catalog/products/${productId}`, {}, { maxAgeMs: 30_000, staleWhileRevalidateMs: 60_000 }).then(async (response) => {
      const body = await response.json() as ItemDetails & { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not load this menu item.");
      if (active) {
        setDetails(body);
        const defaults = editingLine?.optionIds ?? body.optionGroups
          .filter((group) => group.is_required && group.selection_type === "single")
          .flatMap((group) => group.product_options[0] ? [group.product_options[0].id] : []);
        setSelectedIds(defaults);
      }
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : "Could not load this menu item.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [productId, editingLine?.lineKey, editingLine?.optionIds, editingLine?.qty]);

  useEffect(() => {
    isMounted.current = true;
    return () => { isMounted.current = false; };
  }, []);

  useEffect(() => {
    if (sheetPathname.current === pathname) return;
    sheetPathname.current = pathname;
    onClose();
  }, [onClose, pathname]);

  useEffect(() => {
    const body = document.body;
    const previousStyles = {
      position: body.style.position,
      top: body.style.top,
      left: body.style.left,
      width: body.style.width,
      overflow: body.style.overflow,
    };
    const scrollX = window.scrollX;
    const scrollY = window.scrollY;
    body.style.position = "fixed";
    body.style.top = `-${scrollY}px`;
    body.style.left = `-${scrollX}px`;
    body.style.width = `${document.documentElement.clientWidth}px`;
    body.style.overflow = "hidden";
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      body.style.position = previousStyles.position;
      body.style.top = previousStyles.top;
      body.style.left = previousStyles.left;
      body.style.width = previousStyles.width;
      body.style.overflow = previousStyles.overflow;
      const previousScrollBehavior = document.documentElement.style.scrollBehavior;
      document.documentElement.style.scrollBehavior = "auto";
      window.scrollTo(scrollX, scrollY);
      document.documentElement.style.scrollBehavior = previousScrollBehavior;
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [onClose]);

  const selection = useMemo(() => {
    if (!details) return null;
    try {
      return resolveProductOptions(details.optionGroups, selectedIds);
    } catch {
      return null;
    }
  }, [details, selectedIds]);
  const requiredChoiceMissing = Boolean(details?.optionGroups.some((group) => (
    group.is_required && !group.product_options.some((option) => selectedIds.includes(option.id))
  )));
  const soldOut = Boolean(details && (!details.product.isAvailable || (details.product.trackStock && (details.product.stockCount ?? 0) <= 0)));
  const canDeliver = Boolean(details?.vendor.acceptsDelivery && details.product.availableForDelivery);
  const canCollect = Boolean(details?.vendor.acceptsCollection && details.product.availableForCollection);
  const fulfilmentUnavailable = !canDeliver && !canCollect;
  const recommendedProducts = details?.recommendedProducts?.filter((item) =>
    (canDeliver && item.availableForDelivery) || (canCollect && item.availableForCollection),
  ) ?? [];
  const cartQty = lines.filter((line) => line.productId === productId).reduce((sum, line) => sum + line.qty, 0);
  const otherCartQty = cartQty - (editingLine?.qty ?? 0);
  const maxQuantity = details
    ? Math.max(0, details.product.trackStock ? (details.product.stockCount ?? 0) - otherCartQty : 50 - otherCartQty)
    : 1;
  const unitPriceCents = details ? details.product.priceCents + (selection?.priceDeltaCents ?? 0) : 0;
  const selectedRecommendations = recommendedProducts.filter((item) => selectedRecommendationIds.includes(item.id));
  const recommendationsTotalCents = selectedRecommendations.reduce((sum, item) => sum + item.priceCents, 0);

  useEffect(() => {
    if (!details || details.product.id !== productId) return;
    if (!canDeliver) {
      deliveryFeeRequestKey.current = "";
      setDeliveryFeeLabel(canCollect ? "Collection only" : "Unavailable");
      return;
    }
    if (requiredChoiceMissing || !selection) {
      deliveryFeeRequestKey.current = "";
      setDeliveryFeeLabel("Select options");
      return;
    }

    let savedLocation: { lat?: number; lng?: number } | null = null;
    try {
      const saved = localStorage.getItem("freshamade-location");
      savedLocation = saved ? JSON.parse(saved) as { lat?: number; lng?: number } : null;
    } catch (reason) {
      console.error("Could not read the saved delivery location.", reason);
      deliveryFeeRequestKey.current = "";
      setDeliveryFeeLabel("Add address");
      return;
    }
    if (typeof savedLocation?.lat !== "number" || !Number.isFinite(savedLocation.lat)
      || typeof savedLocation.lng !== "number" || !Number.isFinite(savedLocation.lng)) {
      deliveryFeeRequestKey.current = "";
      setDeliveryFeeLabel("Add address");
      return;
    }

    const { lat, lng } = savedLocation;
    const requestKey = JSON.stringify([productId, [...selectedIds].sort(), lat, lng]);
    if (deliveryFeeRequestKey.current === requestKey) return;
    deliveryFeeRequestKey.current = requestKey;
    setDeliveryFeeLabel("Checking…");
    void fetch("/api/cart/quote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lines: [{ productId, qty: 1, optionIds: selectedIds }], fulfilment: "delivery", lat, lng }),
    }).then(async (response) => {
      const result = await response.json() as { deliveryFeeCents?: number; error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not calculate the delivery fee.");
      if (isMounted.current && deliveryFeeRequestKey.current === requestKey) {
        setDeliveryFeeLabel(result.deliveryFeeCents ? zar(result.deliveryFeeCents) : "Free");
      }
    }).catch((reason: unknown) => {
      if (!isMounted.current || deliveryFeeRequestKey.current !== requestKey) return;
      console.error("Could not calculate the delivery fee.", reason);
      setDeliveryFeeLabel("At checkout");
    });
  }, [canCollect, canDeliver, details, productId, requiredChoiceMissing, selectedIds, selection]);

  function toggleOption(group: ProductOptionGroup, optionId: string) {
    setSelectedIds((current) => {
      const groupIds = new Set(group.product_options.map((option) => option.id));
      const selectedInGroup = current.filter((id) => groupIds.has(id));
      if (group.selection_type === "single") {
        return [...current.filter((id) => !groupIds.has(id)), optionId];
      }
      return selectedInGroup.includes(optionId)
        ? current.filter((id) => id !== optionId)
        : [...current, optionId];
    });
  }

  function toggleRecommendation(productId: string) {
    setSelectedRecommendationIds((current) => current.includes(productId)
      ? current.filter((id) => id !== productId)
      : [...current, productId]);
  }

  function addToCart() {
    if (!details || !selection || !details.isOpen || soldOut || fulfilmentUnavailable) return;
    const line: AddCartLine = {
      productId: details.product.id,
      vendorId: details.vendor.id,
      vendorSlug: details.vendor.slug,
      vendorName: details.vendor.businessName,
      name: details.product.name,
      priceCents: unitPriceCents,
      image: details.product.images[0] ?? details.product.image,
      qty: quantity,
      optionIds: [...selectedIds].sort(),
      optionSnapshot: selection.snapshot,
    };
    if (editingLine) replace(editingLine.lineKey, line);
    else {
      add(line);
      for (const recommendation of selectedRecommendations) {
        add({
          productId: recommendation.id,
          vendorId: details.vendor.id,
          vendorSlug: details.vendor.slug,
          vendorName: details.vendor.businessName,
          name: recommendation.name,
          priceCents: recommendation.priceCents,
          image: recommendation.image,
          qty: 1,
          optionIds: [],
          optionSnapshot: [],
        });
      }
    }
    onClose();
  }

  const fulfilmentLabel = canDeliver ? `Delivery fee · ${deliveryFeeLabel}` : deliveryFeeLabel;
  const galleryImages = details?.product.images.length
    ? details.product.images
    : details?.product.image ? [details.product.image] : [];

  function scrollGallery(direction: -1 | 1) {
    const gallery = galleryRef.current;
    if (!gallery) return;
    gallery.scrollBy({ left: gallery.clientWidth * direction, behavior: "smooth" });
  }

  return <div
    className="cm-item-sheet-backdrop"
    role="presentation"
    onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
  >
    <section className="cm-item-sheet" role="dialog" aria-modal="true" aria-labelledby="cm-item-sheet-title">
      <span className="cm-item-sheet-grab" aria-hidden="true" />
      <button className="cm-item-sheet-close" type="button" onClick={onClose} aria-label="Close item options">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
      </button>
      <div className="cm-item-sheet-scroll">
        {loading ? <Loader size={88} label="Loading item options…" className="cm-item-sheet-loading" />
          : error ? <div className="cm-item-sheet-message">
            <h2>Could not load this item</h2>
            <p role="alert">{error}</p>
            <button className="cm-button cm-button--secondary" type="button" onClick={onClose}>Back to menu</button>
          </div>
            : details ? <>
              <div className="cm-item-sheet-hero">
                {galleryImages.length > 0
                  ? <div className={`cm-item-sheet-gallery ${galleryImages.length > 1 ? "has-multiple" : ""}`}>
                    <div
                      className="cm-item-sheet-gallery-track"
                      ref={galleryRef}
                      role="region"
                      aria-label={`${details.product.name} photos`}
                      onScroll={(event) => {
                        const width = event.currentTarget.clientWidth;
                        if (width > 0) setGalleryIndex(Math.round(event.currentTarget.scrollLeft / width));
                      }}
                    >
                      {galleryImages.map((image, index) => <div className="cm-item-sheet-image" key={`${image}-${index}`} role="group" aria-roledescription="slide" aria-label={`${index + 1} of ${galleryImages.length}`}>
                        <Image src={image} alt={`${details.product.name} photo ${index + 1}`} fill sizes="(max-width: 720px) 100vw, 560px" unoptimized priority={index === 0} decoding="async" />
                      </div>)}
                    </div>
                    {galleryImages.length > 1 && <>
                      <button className="cm-item-sheet-gallery-arrow cm-item-sheet-gallery-arrow--previous" type="button" aria-label="Previous photo" onClick={() => scrollGallery(-1)} disabled={galleryIndex === 0}>
                        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>
                      </button>
                      <button className="cm-item-sheet-gallery-arrow cm-item-sheet-gallery-arrow--next" type="button" aria-label="Next photo" onClick={() => scrollGallery(1)} disabled={galleryIndex >= galleryImages.length - 1}>
                        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6" /></svg>
                      </button>
                      <div className="cm-item-sheet-gallery-indicators" aria-label={`Photo ${galleryIndex + 1} of ${galleryImages.length}`}>
                        {galleryImages.map((_, index) => <button
                          key={index}
                          type="button"
                          className={index === galleryIndex ? "is-active" : ""}
                          aria-label={`Show photo ${index + 1}`}
                          aria-current={index === galleryIndex ? "true" : undefined}
                          onClick={() => galleryRef.current?.scrollTo({ left: galleryRef.current.clientWidth * index, behavior: "smooth" })}
                        />)}
                      </div>
                      <span className="cm-item-sheet-gallery-count" aria-live="polite">{galleryIndex + 1} / {galleryImages.length}</span>
                    </>}
                  </div>
                  : <div className="cm-item-sheet-placeholder" aria-hidden="true">🍲</div>}
                <span className="cm-item-sheet-prep">
                  <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
                  {details.product.readyNow || details.product.prepMinutes === 0 ? "Ready now" : `${details.product.prepMinutes} min prep`}
                </span>
              </div>
              <div className={`cm-item-sheet-content ${galleryImages.length ? "has-image" : ""}`}>
                <div className="cm-item-sheet-heading-row">
                  <h2 id="cm-item-sheet-title">{details.product.name}</h2>
                  <span className="cm-item-sheet-price">{zar(details.product.priceCents)}</span>
                </div>
                <div className="cm-item-sheet-vendor">
                  {details.vendor.logo && details.vendor.logo !== failedVendorLogo
                    ? <Image src={details.vendor.logo} alt="" width={22} height={22} unoptimized onError={() => setFailedVendorLogo(details.vendor.logo)} />
                    : <span aria-hidden="true">{details.vendor.businessName.trim().charAt(0).toUpperCase() || "F"}</span>}
                  <span>From <b>{details.vendor.businessName}</b></span>
                </div>
                {details.product.description && <p className="cm-item-sheet-description">{details.product.description}</p>}
                {details.warnings?.map((warning) => <p className="cm-item-sheet-notice is-unavailable" key={warning} role="status">{warning}</p>)}
                {details.vendor.highVolume && <HighVolumeNotice detail />}
                {(!details.isOpen || soldOut || fulfilmentUnavailable || (!soldOut && maxQuantity === 0) || cartQty > 0) && <p className={`cm-item-sheet-notice ${!details.isOpen || soldOut || fulfilmentUnavailable ? "is-unavailable" : ""}`}>
                  {!details.isOpen ? details.vendor.ordersPaused ? "This shop has paused new orders." : details.vendor.capacityReached ? "This shop has reached its current order limit. Please try again later." : "This shop is closed right now."
                    : soldOut ? "This item is currently sold out."
                      : fulfilmentUnavailable ? "This item has no available delivery or collection option."
                      : maxQuantity === 0 ? "You have reached the order limit for this item."
                        : `${cartQty} ${cartQty === 1 ? "is" : "are"} already in your cart`}
                </p>}
              </div>
              <div className="cm-item-sheet-meta" aria-label="Item details">
                <button className="cm-item-sheet-chip cm-item-sheet-chip--review" type="button" aria-expanded={showReviews} aria-controls="cm-item-reviews" onClick={() => setShowReviews((current) => !current)}>
                  <strong>★ {details.reviewSummary.reviewCount ? details.reviewSummary.averageRating.toFixed(1) : "New"}</strong>
                  {details.reviewSummary.reviewCount} {details.reviewSummary.reviewCount === 1 ? "review" : "reviews"}
                </button>
                {fulfilmentLabel && <span className="cm-item-sheet-chip">
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h11v11H3zM14 11h4l3 3v4h-7z" /><circle cx="7.5" cy="19" r="1.5" /><circle cx="17.5" cy="19" r="1.5" /></svg>
                  {fulfilmentLabel}
                </span>}
              </div>
              {showReviews && <section className="cm-item-review-preview" id="cm-item-reviews" aria-label={`${details.product.name} reviews`}>
                <div className="cm-item-review-preview-heading">
                  <h3>Customer reviews</h3>
                  <strong>★ {details.reviewSummary.reviewCount ? details.reviewSummary.averageRating.toFixed(1) : "—"}</strong>
                </div>
                {!details.recentReviews.length ? <p>No reviews yet. Customers can review this item after completing an order.</p>
                  : details.recentReviews.map((review, index) => <article key={`${review.created_at}-${index}`}>
                    <strong aria-label={`${review.rating} out of 5 stars`}>{"★".repeat(review.rating)}{"☆".repeat(5 - review.rating)}</strong>
                    {review.body && <p>{review.body}</p>}
                    <small>{new Intl.DateTimeFormat("en-ZA", { day: "numeric", month: "short", year: "numeric" }).format(new Date(review.created_at))} · Verified order</small>
                  </article>)}
                <Link href={`/v/${details.vendor.slug}/i/${details.product.id}/reviews`} onClick={onClose}>See all {details.reviewSummary.reviewCount} reviews <span aria-hidden>→</span></Link>
              </section>}
              {details.optionGroups.map((group) => {
                const selectedInGroup = group.product_options.filter((option) => selectedIds.includes(option.id));
                const segmented = group.selection_type === "single" && group.is_required && group.product_options.length <= 3;
                const selectedIndex = group.product_options.findIndex((option) => selectedIds.includes(option.id));
                const normalizedGroupName = group.name.trim().toLowerCase();
                const groupHeading = group.is_required
                  ? normalizedGroupName === "size" ? "Choose a size" : `Choose ${normalizedGroupName}`
                  : normalizedGroupName === "extra" || normalizedGroupName === "extras" ? "Add extras" : `Add ${normalizedGroupName}`;
                const headingId = `cm-item-option-heading-${group.id}`;
                return <div className="cm-item-option-group" key={group.id} role="group" aria-labelledby={headingId}>
                  <div className="cm-item-option-heading" id={headingId}>
                    <strong>{groupHeading}</strong>
                    <span className={group.is_required ? "is-required" : ""}>{group.is_required ? "Required" : "Optional"}</span>
                  </div>
                  <div
                    className={`cm-item-option-list ${segmented ? "cm-item-option-list--segmented" : ""} ${group.is_required ? "is-required" : "is-optional"}`}
                    role={group.selection_type === "single" ? "radiogroup" : "group"}
                    aria-label={group.name}
                    style={segmented ? { "--n": group.product_options.length, "--i": Math.max(selectedIndex, 0) } as CSSProperties : undefined}
                  >
                    {segmented && selectedIndex >= 0 && <span className="cm-item-option-segment-thumb" aria-hidden="true" />}
                    {group.product_options.map((option) => {
                      const selected = selectedIds.includes(option.id);
                      const optionPrice = details.product.priceCents + option.price_delta_cents;
                      return <button
                        type="button"
                        key={option.id}
                        className={`cm-item-option ${segmented ? "cm-item-option--segmented" : ""} ${selected ? "is-selected" : ""}`}
                        role={group.selection_type === "single" ? "radio" : "checkbox"}
                        aria-checked={selected}
                        onClick={() => toggleOption(group, option.id)}
                      >
                        <span>{option.name}</span>
                        {segmented
                          ? <small>{zar(optionPrice)}</small>
                          : option.price_delta_cents > 0 && <small>+{zar(option.price_delta_cents)}</small>}
                        <i aria-hidden>{selected && group.selection_type === "multiple" ? "✓" : ""}</i>
                      </button>;
                    })}
                  </div>
                  {group.is_required && selectedInGroup.length === 0 && <p className="cm-item-option-error">Choose one to continue.</p>}
                </div>;
              })}
              {!editingLine && recommendedProducts.length > 0 && <section className="cm-item-recommendations" aria-labelledby="cm-item-recommendations-title">
                <div className="cm-item-recommendations-heading">
                  <div>
                    <h3 id="cm-item-recommendations-title">People also added</h3>
                    <p>Popular sides from this shop</p>
                  </div>
                </div>
                <div className="cm-item-recommendations-rail" aria-label="Recommended sides">
                  {recommendedProducts.map((recommendation) => {
                    const selected = selectedRecommendationIds.includes(recommendation.id);
                    return <article className={`cm-item-recommendation${selected ? " is-selected" : ""}`} key={recommendation.id}>
                      <div className="cm-item-recommendation-image">
                        <Image src={recommendation.image} alt={recommendation.name} fill sizes="112px" unoptimized loading="lazy" />
                      </div>
                      <strong>{recommendation.name}</strong>
                      <span>{zar(recommendation.priceCents)}</span>
                      <button
                        type="button"
                        aria-label={`${selected ? "Remove" : "Add"} ${recommendation.name} ${selected ? "from" : "to"} your order`}
                        aria-pressed={selected}
                        onClick={() => toggleRecommendation(recommendation.id)}
                      >{selected ? "✓" : "+"}</button>
                    </article>;
                  })}
                </div>
              </section>}
            </> : null}
      </div>
      {details && !loading && !error && <div className="cm-item-sheet-footer">
        <div className="cm-quantity cm-item-sheet-quantity" aria-label="Quantity">
          <button type="button" disabled={quantity <= 1} aria-label="Decrease quantity" onClick={() => setQuantity((value) => Math.max(1, value - 1))}>−</button>
          <span>{quantity}</span>
          <button type="button" disabled={quantity >= maxQuantity} aria-label="Increase quantity" onClick={() => setQuantity((value) => Math.min(maxQuantity, value + 1))}>+</button>
        </div>
        <button className="cm-button" type="button" disabled={!details.isOpen || soldOut || fulfilmentUnavailable || requiredChoiceMissing || !selection || quantity > maxQuantity} onClick={addToCart}>
          <span>{!details.isOpen ? "Shop closed" : soldOut ? "Sold out" : fulfilmentUnavailable ? "Unavailable" : editingLine ? "Save changes" : "Add to order"}</span>
          <strong>{zar(unitPriceCents * quantity + recommendationsTotalCents)}</strong>
        </button>
      </div>}
    </section>
  </div>;
}
