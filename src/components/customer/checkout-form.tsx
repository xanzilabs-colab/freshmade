"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { TomTomMapCanvas } from "@/components/maps/tomtom-map-canvas";
import { OpenStreetMapCanvas } from "@/components/maps/openstreetmap-canvas";
import { isTomTomAvailable } from "@/lib/maps/tomtom";
import { useCart } from "./cart-store";
import { zar } from "@/lib/money";
import { optionSummary } from "@/lib/product-options";
import { ensureCustomerSession } from "@/lib/customer-session";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { useAccurateLocation } from "@/hooks/useAccurateLocation";
import { canPayWithWallet } from "@/lib/customer-wallet";
import { isScheduledShopCart, isUnifiedShopCart } from "@/lib/shop-cart";
import { isAlcoholicShopText } from "@/lib/shop/alcohol";
import { publicAppUrl } from "@/lib/public-app-url";
import { DEFAULT_DRIVER_TIP_RAND, wholeRandTipCents, type DriverTipSelection } from "@/lib/driver-tips";
import { DriverTipSelector } from "./driver-tip-selector";

const DeliveryLocationPicker = dynamic(() => import("@/components/DeliveryLocationPicker"), { ssr: false });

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

type MinimumOrderViolation = { vendorId: string; businessName: string; subtotalCents: number; minimumOrderCents: number; shortfallCents: number };
type PaymentOption = "apple_pay" | "google_pay" | "card" | "saved_card" | "pay_online" | "wallet" | "cash_delivery" | "payshap";
type SavedCard = { id: string; brand: string | null; last4: string; exp_month: string | null; exp_year: string | null; bank: string | null; nickname: string; is_default: boolean };
type CheckoutWallet = { walletId: string; balanceCents: number };

const svgProps = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.9, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;
const Icon = {
  bike: <svg {...svgProps}><circle cx="6" cy="17" r="3" /><circle cx="18" cy="17" r="3" /><path d="M6 17l3-7h5l4 7M9 10L8 7H6M13 7h3" /></svg>,
  bag: <svg {...svgProps}><path d="M6 8h12l1 12H5L6 8z" /><path d="M9 8V6a3 3 0 0 1 6 0v2" /></svg>,
  pin: <svg {...svgProps}><path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></svg>,
  chev: <svg {...svgProps}><path d="M6 9l6 6 6-6" /></svg>,
  card: <svg {...svgProps}><rect x="2.5" y="5" width="19" height="14" rx="3" /><path d="M2.5 10h19M6.5 15h4" /></svg>,
  bank: <svg {...svgProps}><path d="M3 10l9-6 9 6M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18" /></svg>,
  cash: <svg {...svgProps}><rect x="2.5" y="6" width="19" height="12" rx="2.5" /><circle cx="12" cy="12" r="2.8" /><path d="M6 9.5v.01M18 14.5v.01" /></svg>,
  lock: <svg {...svgProps} strokeWidth={2}><rect x="4.5" y="10.5" width="15" height="10" rx="2.5" /><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" /></svg>,
  edit: <svg {...svgProps}><path d="M4 20h4L19 9l-4-4L4 16v4z" /></svg>,
  check: <svg {...svgProps} strokeWidth={2.4}><path d="M5 12.5l4.5 4.5L19 7" /></svg>,
  applePay: <svg {...svgProps} stroke="none" fill="currentColor"><path d="M18.7 12.8c0-3 2.5-4.5 2.6-4.6a5.5 5.5 0 0 0-4.3-2.3c-1.8-.2-3.5 1.1-4.4 1.1-.9 0-2.3-1.1-3.8-1.1a5.8 5.8 0 0 0-4.9 3c-2.1 3.6-.5 9 1.5 11.9 1 1.4 2.2 3 3.7 2.9 1.5-.1 2.1-1 3.9-1 1.8 0 2.3 1 3.9 1 1.6 0 2.6-1.5 3.6-2.9a12.8 12.8 0 0 0 1.6-3.3 5.2 5.2 0 0 1-3.4-4.7ZM16 4c.8-1 1.4-2.4 1.2-3.8-1.2.1-2.6.8-3.4 1.8-.7.8-1.4 2.2-1.2 3.6 1.3.1 2.6-.7 3.4-1.6Z" /></svg>,
  googlePay: <svg {...svgProps} stroke="none"><path fill="#4285F4" d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.9h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.4Z" /><path fill="#34A853" d="M12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1a5.9 5.9 0 0 1-5.5-4.1H3.2v2.6A10 10 0 0 0 12 22Z" /><path fill="#FBBC05" d="M6.5 14a6 6 0 0 1 0-3.9V7.5H3.2a10 10 0 0 0 0 9l3.3-2.5Z" /><path fill="#EA4335" d="M12 6a5.4 5.4 0 0 1 3.8 1.5l2.9-2.9A9.6 9.6 0 0 0 12 2a10 10 0 0 0-8.8 5.5l3.3 2.6A5.9 5.9 0 0 1 12 6Z" /></svg>,
};

function CheckoutMap({ location, editable, onEdit, onCenterChange }: {
  location: { lat: number; lng: number } | null;
  editable: boolean;
  onEdit: () => void;
  onCenterChange: (center: { lat: number; lng: number }) => void;
}) {
  const [mapError, setMapError] = useState("");
  if (!location) {
    return <div className="cm-co-map is-empty">
      <span>Set your delivery pin on the map</span>
      <button type="button" className="cm-button cm-button--secondary cm-button--small" onClick={onEdit}>Choose pin</button>
    </div>;
  }
  const showTomTomMap = isTomTomAvailable() && !mapError;
  return <div className="cm-co-map">
    {showTomTomMap
      ? <TomTomMapCanvas
        className="cm-co-map-canvas"
        center={{ lat: location.lat, lng: location.lng }}
        zoom={16}
        onError={(message) => {
          console.error("TomTom checkout map failed; falling back to OpenStreetMap pin placement.", message);
          setMapError(message);
        }}
        onMoveEnd={onCenterChange}
      />
      : <OpenStreetMapCanvas
        className="cm-co-map-canvas"
        center={{ lat: location.lat, lng: location.lng }}
        zoom={16}
        onMoveEnd={onCenterChange}
      />}
    <span className="cm-co-map-location-status">Pin set on map</span>
    <span className="cm-co-map-pin" aria-hidden>
      <svg viewBox="0 0 44 56"><ellipse cx="22" cy="53" rx="8" ry="2.5" fill="rgba(0,0,0,.18)" /><path d="M22 1C10.4 1 1 10.1 1 21.7c0 14.6 17.2 28.6 19.8 30.8a1.7 1.7 0 0 0 2.4 0C25.8 50.3 43 36.3 43 21.7 43 10.1 33.6 1 22 1z" fill="#004F50" /><circle cx="22" cy="21.5" r="12.5" fill="#A7E6E1" /><circle cx="22" cy="21.5" r="5" fill="#004F50" /></svg>
    </span>
    {editable && <button type="button" className="cm-co-map-edit" aria-label="Change delivery pin" onClick={onEdit}>{Icon.edit}</button>}
  </div>;
}

export function CheckoutForm() {
  const idempotencyKey = useRef<string>(crypto.randomUUID());
  const cart = useCart();
  const router = useRouter();
  const { locate } = useAccurateLocation();
  const hasClosedShopProducts = cart.lines.some((line) => line.scheduleWhenClosed);
  const unifiedShopOrder = isUnifiedShopCart(cart.lines);
  const scheduledShop = isScheduledShopCart(cart.lines);
  const requiresAgeConfirmation = cart.lines.some((line) =>
    line.isAlcoholic === true || line.isRestricted === true || isAlcoholicShopText(line.name));
  const [fulfilment, setFulfilment] = useState<"delivery" | "collection">("delivery");
  const [fulfilmentOptions, setFulfilmentOptions] = useState<{ delivery: boolean; collection: boolean } | null>(null);
  const [fulfilmentOptionsError, setFulfilmentOptionsError] = useState("");
  const [paymentOption, setPaymentOption] = useState<PaymentOption>("card");
  const [onlyPayShap, setOnlyPayShap] = useState(false);
  const [payShapWaiting, setPayShapWaiting] = useState<{
    recipients: { recipientName: string | null; shapId: string | null; amountCents: number; reference: string | null; expiresAt: string | null }[];
    reference: string | null;
    expiresAt: string | null;
  } | null>(null);
  const [payShapOrderIds, setPayShapOrderIds] = useState<string[]>([]);
  const [payShapRemaining, setPayShapRemaining] = useState(15 * 60);
  const [savedCards, setSavedCards] = useState<SavedCard[]>([]);
  const [checkoutWallet, setCheckoutWallet] = useState<CheckoutWallet | null>(null);
  const [walletLoading, setWalletLoading] = useState(true);
  const [walletIsGuest, setWalletIsGuest] = useState(false);
  const [walletLoadError, setWalletLoadError] = useState("");
  const [savedPaymentMethodId, setSavedPaymentMethodId] = useState("");
  const [saveCard, setSaveCard] = useState(false);
  const [cardNickname, setCardNickname] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [email, setEmail] = useState("");
  const [landmark, setLandmark] = useState("");
  const [note, setNote] = useState("");
  const [cutlery, setCutlery] = useState(false);
  const [orderOpen, setOrderOpen] = useState(false);
  const [consent, setConsent] = useState(false);
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [error, setError] = useState("");
  const [quoteError, setQuoteError] = useState("");
  const [quote, setQuote] = useState<{ subtotalCents: number; discountCents: number; deliveryFeeCents: number; serviceFeeCents: number; totalCents: number; minimumOrderViolations: MinimumOrderViolation[]; scheduledReleaseAt: string | null; scheduledDeliveryAt: string | null } | null>(null);
  const [tipSelection, setTipSelection] = useState<DriverTipSelection>({
    amountCents: wholeRandTipCents(DEFAULT_DRIVER_TIP_RAND),
    custom: false,
  });
  const [tipValid, setTipValid] = useState(true);
  const [promoCode, setPromoCode] = useState("");
  const [location, setLocation] = useState<{ lat: number; lng: number; label?: string; accuracy?: number } | null>(null);
  const [pinConfirmed, setPinConfirmed] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [accountStatus, setAccountStatus] = useState<"checking" | "guest" | "saved" | "error">("checking");
  const [accountError, setAccountError] = useState("");
  const walletOption: "apple_pay" | "google_pay" = typeof navigator !== "undefined" && /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent) && /Safari/.test(navigator.userAgent)
    ? "apple_pay"
    : "google_pay";
  const paymentOptions: PaymentOption[] = onlyPayShap
    ? ["payshap"]
    : scheduledShop
    ? [walletOption, "wallet", "card", "pay_online"]
    : [
      walletOption,
      "wallet",
      "card",
      "pay_online",
      ...(fulfilment === "delivery" ? ["cash_delivery"] as const : []),
    ];
  useEffect(() => {
    let active = true;
    void fetch("/api/payments/config", { cache: "no-store" })
      .then(async (response) => {
        const body = await response.json() as { onlyPayShap?: boolean };
        if (response.ok && active) {
          const enabled = body.onlyPayShap === true;
          setOnlyPayShap(enabled);
          if (enabled) setPaymentOption("payshap");
        }
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!payShapWaiting?.expiresAt) return;
    const expires = Date.parse(payShapWaiting.expiresAt);
    if (!Number.isFinite(expires)) return;
    const update = () => setPayShapRemaining(Math.max(0, Math.ceil((expires - Date.now()) / 1000)));
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [payShapWaiting]);
  useEffect(() => {
    if (scheduledShop && (paymentOption.includes("cash") || paymentOption.includes("_delivery") || paymentOption.includes("_collection"))) {
      setPaymentOption("card");
    }
  }, [paymentOption, scheduledShop]);
  const subtotalCents = cart.lines.reduce((sum, line) => sum + line.qty * line.priceCents, 0);
  const tipAmountCents = fulfilment === "delivery" ? tipSelection.amountCents : 0;
  const payableTotalCents = quote ? quote.totalCents + tipAmountCents : null;
  const itemCount = cart.lines.reduce((sum, line) => sum + line.qty, 0);
  const orderSourceLabel = cart.lines[0]?.vendorName ?? "the shop";

  useEffect(() => {
    try {
      setPromoCode(localStorage.getItem("freshamade-discount-code")?.trim().toUpperCase() ?? "");
    } catch {
      setPromoCode("");
    }
  }, []);

  const updateMapPin = useCallback((point: { lat: number; lng: number }) => {
    setLocation((current) => current ? { ...current, ...point, label: "Pin set on map" } : null);
    setPinConfirmed(true);
    const detail = { ...location, ...point, label: "Pin set on map", pinConfirmed: true };
    try {
      localStorage.setItem("freshamade-location", JSON.stringify(detail));
    } catch {
      // The selected pin remains available for this checkout session.
    }
    window.dispatchEvent(new CustomEvent("freshmade:location-updated", { detail }));
  }, [location]);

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
      body: JSON.stringify({
        productIds: [...new Set(cart.lines.map((line) => line.productId))],
        scheduledShop,
      }),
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
  }, [cart.lines, scheduledShop]);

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
    let active = true;
    void ensureCustomerSession()
      .then(() => fetch("/api/account/payments", { cache: "no-store" }))
      .then(async (response) => {
        const result = await response.json() as { paymentMethods?: SavedCard[]; error?: string };
        if (!response.ok) throw new Error(result.error ?? "Could not load saved cards.");
        if (!active) return;
        const cards = result.paymentMethods ?? [];
        setSavedCards(cards);
        setSavedPaymentMethodId(cards.find((card) => card.is_default)?.id ?? cards[0]?.id ?? "");
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    const loadWallet = async () => {
      const { data, error: sessionError } = await supabaseBrowser().auth.getSession();
      if (sessionError) throw sessionError;
      const guest = !data.session || Boolean(data.session.user.is_anonymous);
      if (active) {
        setWalletIsGuest(guest);
        if (guest) {
          setCheckoutWallet({ walletId: "", balanceCents: 0 });
          setWalletLoading(false);
        }
      }
      await ensureCustomerSession();
      const response = await fetch("/api/account/wallet", { cache: "no-store" });
      const result = await response.json() as { wallet?: CheckoutWallet; error?: string };
      if (!response.ok || !result.wallet) throw new Error(result.error ?? "Could not load your Fetcha wallet.");
      if (active) {
        setCheckoutWallet(guest ? { ...result.wallet, balanceCents: 0 } : result.wallet);
        setWalletLoadError("");
      }
    };
    void loadWallet().catch((reason: unknown) => {
      if (active) setWalletLoadError(reason instanceof Error ? reason.message : "Could not load your Fetcha wallet.");
    }).finally(() => { if (active) setWalletLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    function readLocation() {
      try {
        const saved = JSON.parse(localStorage.getItem("freshamade-location") ?? "null") as { lat?: number; lng?: number; label?: string; accuracy?: number } | null;
        if (saved && Number.isFinite(saved.lat) && Number.isFinite(saved.lng)) {
          setLocation({ lat: saved.lat as number, lng: saved.lng as number, label: saved.label, accuracy: saved.accuracy });
          setPinConfirmed(saved.accuracy === undefined || saved.accuracy <= 50);
        } else {
          setLocation(null);
          setPinConfirmed(false);
        }
      } catch {
        setLocation(null);
      }
    }
    const onLocationUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{ lat: number; lng: number; label?: string; accuracy?: number; pinConfirmed?: boolean }>).detail;
      if (Number.isFinite(detail?.lat) && Number.isFinite(detail?.lng)) {
        setLocation({ lat: detail.lat, lng: detail.lng, label: detail.label, accuracy: detail.accuracy });
        setPinConfirmed(detail.pinConfirmed ?? (detail.accuracy === undefined || detail.accuracy <= 50));
      } else readLocation();
    };
    readLocation();
    window.addEventListener("freshmade:location-updated", onLocationUpdated);
    return () => window.removeEventListener("freshmade:location-updated", onLocationUpdated);
  }, []);

  function confirmDeliveryPin(selection: { formattedAddress: string; landmarkNote: string; lat: number; lng: number; accuracy: number | null }) {
    const updated = {
      lat: selection.lat,
      lng: selection.lng,
      accuracy: selection.accuracy ?? undefined,
      label: selection.formattedAddress.trim() || "Pin set on map",
      pinConfirmed: true,
    };
    setLocation(updated);
    setPinConfirmed(true);
    setMapOpen(false);
    setError("");
    try {
      localStorage.setItem("freshamade-location", JSON.stringify(updated));
    } catch {
      setError("Pin is set for this checkout, but this browser could not save it for next time.");
    }
    window.dispatchEvent(new CustomEvent("freshmade:location-updated", { detail: updated }));
  }

  async function handleUseMyLocation() {
    setError("");
    try {
      const fix = await locate();
      const updated = { lat: fix.lat, lng: fix.lng, accuracy: fix.accuracy, label: "Pin set on map", pinConfirmed: fix.accuracy <= 50 };
      setLocation(updated);
      setPinConfirmed(fix.accuracy <= 50);
      try {
        localStorage.setItem("freshamade-location", JSON.stringify(updated));
      } catch {
        // Location remains available in this checkout session.
      }
      window.dispatchEvent(new CustomEvent("freshmade:location-updated", { detail: updated }));
      if (fix.accuracy > 50) {
        setError(`GPS accuracy is about ${Math.round(fix.accuracy)} m. Check and confirm the pin on the map before ordering.`);
        setMapOpen(true);
      }
    } catch {
      setPinConfirmed(false);
      setError("Location access is unavailable. Set your pin manually on the map.");
      setMapOpen(true);
    }
  }

  useEffect(() => {
    if (!cart.lines.length || !fulfilmentOptions) {
      setQuote(null);
      setQuoteError(fulfilmentOptionsError);
      return;
    }
    if (fulfilment === "delivery" && !location) {
      setQuote(null);
      setQuoteError("Set a delivery pin to calculate the delivery fee.");
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      const fetchQuote = async (isScheduledShop: boolean) => {
        const response = await fetch("/api/cart/quote", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            lines: cart.lines.map(({ productId, qty, optionIds }) => ({ productId, qty, optionIds })),
            fulfilment,
            scheduledShop: isScheduledShop,
            ...(promoCode ? { promoCode } : {}),
            ...(location ? { lat: location.lat, lng: location.lng } : {}),
            ...(fulfilment === "collection" && contactPhone.trim() ? { phone: contactPhone } : {}),
          }),
        });
        const result = await response.json() as { subtotalCents?: number; discountCents?: number; deliveryFeeCents?: number; serviceFeeCents?: number; totalCents?: number; minimumOrderViolations?: MinimumOrderViolation[]; scheduledReleaseAt?: string | null; scheduledDeliveryAt?: string | null; error?: string; code?: string };
        if (!response.ok) {
          throw Object.assign(new Error(result.error ?? "Could not confirm your order total."), { code: result.code });
        }
        return result;
      };
      void (async () => {
        let result: Awaited<ReturnType<typeof fetchQuote>>;
        if (unifiedShopOrder) {
          try {
            result = await fetchQuote(false);
            if (active && scheduledShop) cart.setScheduledShop(false);
          } catch (reason) {
            const code = reason instanceof Error && "code" in reason ? reason.code : null;
            if (code === "vendor_closed") {
              result = await fetchQuote(true);
              if (active) cart.setScheduledShop(true);
            } else {
              if (active && scheduledShop) cart.setScheduledShop(false);
              throw reason;
            }
          }
        } else {
          result = await fetchQuote(false);
        }
        if (active) {
          setQuote({
            subtotalCents: result.subtotalCents ?? subtotalCents,
            discountCents: result.discountCents ?? 0,
            deliveryFeeCents: result.deliveryFeeCents ?? 0,
            serviceFeeCents: result.serviceFeeCents ?? 0,
            totalCents: result.totalCents ?? subtotalCents,
            minimumOrderViolations: result.minimumOrderViolations ?? [],
            scheduledReleaseAt: result.scheduledReleaseAt ?? null,
            scheduledDeliveryAt: result.scheduledDeliveryAt ?? null,
          });
          setQuoteError("");
        }
      })().catch((reason: unknown) => {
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
  }, [cart, contactPhone, fulfilment, fulfilmentOptions, fulfilmentOptionsError, location, promoCode, scheduledShop, subtotalCents, unifiedShopOrder]);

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
        if (!location || !pinConfirmed) {
          setError("Set and confirm your delivery pin on the map before ordering.");
          setMapOpen(true);
          setBusy(false);
          return;
        }
        coords = { lat: location.lat, lng: location.lng };
      }
      const orderNote = [note.trim(), cutlery ? "Cutlery needed" : ""].filter(Boolean).join(" · ");
      const response = await fetch("/api/checkout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey.current,
        },
        body: JSON.stringify({
          idempotencyKey: idempotencyKey.current,
          lines: cart.lines.map(({ productId, qty, optionIds, noteToButcher }) => ({
            productId, qty, optionIds, ...(noteToButcher?.trim() ? { noteToButcher: noteToButcher.trim() } : {}),
          })),
          fulfilment,
          paymentMethod: paymentOption === "payshap" || paymentOption === "pay_online" ? "eft" : paymentOption.includes("cash") ? "cash" : "card",
          paymentOption,
          ...(paymentOption === "saved_card" ? { savedPaymentMethodId } : {}),
          ...(promoCode ? { promoCode } : {}),
          saveCard: paymentOption === "card" && saveCard,
          cardNickname: paymentOption === "card" ? cardNickname : undefined,
          contactName,
          contactPhone,
          ...(paymentOption !== "cash_delivery" && email ? { email } : {}),
          deliveryDescription: fulfilment === "delivery" ? landmark.trim() || undefined : undefined,
          deliveryAccuracyM: fulfilment === "delivery" && location?.accuracy !== undefined ? Math.ceil(location.accuracy) : undefined,
          pinConfirmed: fulfilment === "delivery" ? pinConfirmed : undefined,
          note: orderNote,
          tipAmount: tipAmountCents / 100,
          consent,
          ageConfirmed,
          scheduledShop,
          ...coords,
          ref: typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("ref") : null,
        }),
      });
      const body = await response.json() as {
        error?: string;
        orderIds?: string[];
        groupId?: string;
        redirectUrl?: string;
        payshap?: {
          recipients: { recipientName: string | null; shapId: string | null; amountCents: number; reference: string | null; expiresAt: string | null }[];
          reference: string | null;
          expiresAt: string | null;
        };
      };
      if (!response.ok) throw new Error(body.error ?? "Could not place your order.");
      if (body.payshap) {
        setPayShapWaiting(body.payshap);
        setPayShapOrderIds(body.orderIds ?? []);
        return;
      }
      if (body.redirectUrl) {
        window.location.assign(body.redirectUrl);
        return;
      }
      cart.clear();
      if (body.orderIds?.[0]) router.push(`/orders/${body.orderIds[0]}`);
      else if (body.groupId) router.push(`/orders?paid=${body.groupId}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not place your order.");
    } finally {
      setBusy(false);
    }
  }

  if (payShapWaiting) {
    const minutes = Math.floor(payShapRemaining / 60);
    const seconds = payShapRemaining % 60;
    const copyText = async (value: string) => navigator.clipboard.writeText(value);
    return <section className="cm-settings-card cm-settings-form" aria-live="polite">
      <h2>Waiting for PayShap payment</h2>
      <p className="cm-settings-note">Pay in your banking app using the exact amount and reference below, then tap &ldquo;Payment made&rdquo;.</p>
      {payShapWaiting.recipients.map((recipient, index) => <article className="card mt-4 p-4" key={`${recipient.reference}-${index}`}>
        <div className="grid gap-2">
          <span><strong>Recipient</strong><br />{recipient.recipientName ?? "Fetcha"}</span>
          <span><strong>ShapID</strong><br />{recipient.shapId ?? "Not configured"} {recipient.shapId && <button type="button" className="cm-link-button" onClick={() => void copyText(recipient.shapId!)}>Copy</button>}</span>
          <span><strong>Exact amount</strong><br />{zar(recipient.amountCents)} {<button type="button" className="cm-link-button" onClick={() => void copyText((recipient.amountCents / 100).toFixed(2))}>Copy</button>}</span>
          <span><strong>Payment reference</strong><br />{recipient.reference ?? "Unavailable"} {recipient.reference && <button type="button" className="cm-link-button" onClick={() => void copyText(recipient.reference!)}>Copy</button>}</span>
        </div>
      </article>)}
      <p className="mt-4 text-center text-2xl font-black" role="timer">{String(minutes).padStart(2, "0")}:{String(seconds).padStart(2, "0")}</p>
      {payShapRemaining === 0 && <p role="alert" className="cm-cart-warning">This waiting window has expired. If you already paid, contact the recipient for a refund and keep the payment reference.</p>}
      <button type="button" className="btn btn-primary mt-4 w-full" disabled={payShapRemaining === 0} onClick={() => {
        cart.clear();
        if (payShapOrderIds[0]) router.push(`/orders/${payShapOrderIds[0]}`);
        else if (typeof window !== "undefined") window.location.assign("/orders");
      }}>Payment made</button>
    </section>;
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
          : accountError || "You are signed in to another Fetcha app. Switch accounts before placing a customer order."}
      </p>
      <Link className="cm-button" href={accountStatus === "guest" ? "/account/sign-in?preserve=guest" : "/account/sign-in"}>Save account and continue</Link>
      <p className="cm-settings-note">Your cart is saved on this device and will be here when you return.</p>
    </>}
  </section>;

  const blocked = busy || !consent || (requiresAgeConfirmation && !ageConfirmed) || !quote || quote.minimumOrderViolations.length > 0 || Boolean(quoteError)
    || (hasClosedShopProducts && !scheduledShop)
    || (paymentOption === "saved_card" && !savedPaymentMethodId)
    || (paymentOption === "wallet" && (walletLoading || !checkoutWallet || payableTotalCents === null || checkoutWallet.balanceCents < payableTotalCents))
    || (fulfilment === "delivery" && !tipValid)
    || (fulfilment === "delivery" && (!location || !pinConfirmed));
  const total = payableTotalCents !== null ? zar(payableTotalCents) : null;
  const online = paymentOption !== "wallet" && paymentOption !== "cash_delivery" && paymentOption !== "payshap";
  const walletLabel = paymentOption === "apple_pay" ? "Apple Pay" : paymentOption === "google_pay" ? "Google Pay" : null;
  const modeIndex = fulfilment === "collection" ? 1 : 0;

  return (
    <>
    <form onSubmit={submit} className="cm-checkout-form">
      <div className="cm-checkout-layout">
        <div className="cm-checkout-fields">

          {/* Delivery / collection switch */}
          <section className="cm-co-sec">
            <div className="cm-modesw" role="radiogroup" aria-label="Delivery or collection" style={{ "--i": modeIndex } as React.CSSProperties}>
              <span className="cm-modesw-thumb" aria-hidden />
              {(["delivery", "collection"] as const).map((value) => {
                const unavailable = !fulfilmentOptions || !fulfilmentOptions[value];
                return <button
                  type="button"
                  key={value}
                  role="radio"
                  aria-checked={fulfilment === value}
                  disabled={unavailable || busy}
                  className={fulfilment === value ? "is-on" : ""}
                  onClick={() => {
                    setFulfilment(value);
                    if (value === "collection" && paymentOption === "cash_delivery") {
                      setPaymentOption("card");
                    }
                  }}
                >
                  {value === "delivery" ? Icon.bike : Icon.bag}
                 <span><b>{value === "delivery" ? "Delivery" : "Collection"}</b><small>{fulfilmentOptions && unavailable ? "Not available" : value === "delivery" ? (quote?.deliveryFeeCents ? zar(quote.deliveryFeeCents) : "To your door") : "No delivery fee"}</small></span>
                </button>;
              })}
            </div>
            <div className="cm-co-banner">
              {fulfilment === "delivery" ? Icon.bike : Icon.pin}
              <p>{fulfilment === "delivery"
                ? <><b>Delivered to your door</b>{scheduledShop ? "Your delivery is scheduled for the next available delivery window." : "Timing is confirmed after your order is accepted."}</>
                : unifiedShopOrder
                  ? <><b>Collect your order</b>Collection details are confirmed after checkout.</>
                  : <><b>Collect from {orderSourceLabel}</b>Pick up once your order is ready.</>}</p>
            </div>
            {fulfilmentOptionsError && <p className="cm-cart-warning" role="alert">{fulfilmentOptionsError}</p>}
          </section>

          {/* Your order + cutlery */}
          <section className="cm-co-sec">
            <button type="button" className="cm-co-row" aria-expanded={orderOpen} onClick={() => setOrderOpen((open) => !open)}>
              <span className="cm-co-row-copy"><b>Your order</b><small>{itemCount} {itemCount === 1 ? "product" : "products"}{!unifiedShopOrder && <> from <strong>{orderSourceLabel}</strong></>}</small></span>
              <span className={`cm-co-chev ${orderOpen ? "is-up" : ""}`}>{Icon.chev}</span>
            </button>
            {orderOpen && <div className="cm-co-orderlist">
              {cart.lines.map((line) => <div key={line.lineKey} className="cm-co-orderline">
                <span>{line.qty} × {line.name}{optionSummary(line.optionSnapshot) && <small>{optionSummary(line.optionSnapshot)}</small>}</span>
                <span>{zar(line.qty * line.priceCents)}</span>
              </div>)}
            </div>}
            <button type="button" className="cm-co-row" role="switch" aria-checked={cutlery} onClick={() => setCutlery((v) => !v)}>
              <span className="cm-co-icon">{Icon.bag}</span>
              <span className="cm-co-row-copy"><b>Need cutlery?</b><small>Help us cut waste. Only ask when you need it.</small></span>
              <span className={`cm-tgl ${cutlery ? "is-on" : ""}`}><i /></span>
            </button>
          </section>

          {/* Details */}
          <section className="cm-co-sec">
            <h2>Your details</h2>
            <label className="cm-form-field">Full name<input required minLength={2} maxLength={60} className="cm-input" value={contactName} onChange={(event) => setContactName(event.target.value)} autoComplete="name" placeholder="Your name" /></label>
            <label className="cm-form-field">WhatsApp number<input required className="cm-input" value={contactPhone} onChange={(event) => setContactPhone(event.target.value)} placeholder="e.g. 082 123 4567" inputMode="tel" autoComplete="tel" /></label>
            {online && <label className="cm-form-field">Email for your payment receipt<input className="cm-input" required type="email" autoComplete="email" maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" /></label>}
          </section>

          {/* Delivery address */}
          {fulfilment === "delivery" && <section className="cm-co-sec">
            <h2>Delivery address</h2>
            <CheckoutMap location={location} editable onEdit={() => setMapOpen(true)} onCenterChange={updateMapPin} />
            <button type="button" className="cm-checkout-address" onClick={() => window.dispatchEvent(new CustomEvent("freshmade:open-addresses"))}>
              <span className="cm-checkout-address-icon" aria-hidden>{Icon.pin}</span>
              <span><strong>{location?.label && !/address not found|address unavailable|current location|^-?\d+(?:\.\d+)?,\s*-?\d+(?:\.\d+)?$/i.test(location.label) ? location.label : "Pin set on map"}</strong><small>{location ? "Pin location for delivery" : "Choose a saved address or set a map pin"}</small></span>
              <span className="cm-checkout-address-change">Change</span>
            </button>
            <div className="cm-checkout-address-actions">
              <button type="button" className="cm-button cm-button--secondary cm-button--small" onClick={() => setMapOpen(true)}>Open full map</button>
              <button type="button" className="cm-button cm-button--secondary cm-button--small" onClick={() => void handleUseMyLocation()}>Use my location</button>
            </div>
            <p className="cm-checkout-hint">A map pin sets your delivery point. Address lookup is optional.</p>
            {location?.accuracy !== undefined && location.accuracy > 50 && !pinConfirmed && <p className="cm-cart-warning" role="status">GPS accuracy is about {Math.round(location.accuracy)} m. Please check and confirm the pin on the map.</p>}
            <label className="cm-form-field">Delivery address or landmark <span>(optional when your pin is set)</span><input maxLength={300} className="cm-input" value={landmark} onChange={(event) => setLandmark(event.target.value)} placeholder="Add directions for the driver (optional)" /></label>
            <label className="cm-form-field">Note for the driver (optional)<textarea className="cm-input" value={note} onChange={(event) => setNote(event.target.value)} maxLength={280} rows={2} placeholder="Gate colour, call on arrival…" /></label>
          </section>}

{fulfilment === "collection" && <section className="cm-co-sec">
  <h2>Collection point</h2>
  <div className="cm-co-row">
    <span className="cm-co-icon">{Icon.pin}</span>
    <span className="cm-co-row-copy">
      {unifiedShopOrder
        ? <><b>Collection point</b><small>Confirmed after checkout</small></>
        : <><b>{orderSourceLabel}</b><small>In store</small></>}
    </span>
  </div>
</section>}

          {hasClosedShopProducts && <section className="cm-co-sec">
            <h2>Order unavailable. Outside delivery hours.</h2>
            {scheduledShop
              ? <p className="cm-checkout-hint">{quote?.scheduledDeliveryAt
                ? `Schedule and pay now to reserve your items. The order will be released when delivery hours begin; estimated delivery is from ${scheduleTime(quote.scheduledDeliveryAt)}. Other scheduled orders are included in this estimate.`
                : "Checking the next delivery window and order queue…"}
              </p>
              : <p className="cm-checkout-hint">Remove any food items from this order to schedule delivery.</p>}
          </section>}

          {/* Payment */}
          <section className="cm-co-sec">
            <h2>Payment</h2>
            <div className="cm-pay-card" role="radiogroup" aria-label="Payment method">
              {paymentOptions.map((value) => {
                const walletInsufficient = value === "wallet" && !canPayWithWallet(checkoutWallet?.balanceCents, payableTotalCents ?? undefined);
                const title = value === "apple_pay"
                  ? "Apple Pay"
                  : value === "payshap"
                    ? "PayShap"
                  : value === "google_pay"
                    ? "Google Pay"
                    : value === "pay_online"
                      ? "Pay online"
                    : value === "wallet"
                      ? "Fetcha wallet"
                      : value === "cash_delivery"
                        ? "Cash on delivery"
                        : "Credit or debit card";
                const description = value === "apple_pay" || value === "google_pay"
                  ? "Fastest checkout with the wallet on this device."
                  : value === "payshap"
                    ? "Pay the displayed ShapID in your banking app using the payment reference."
                  : value === "pay_online"
                    ? "Opens Paystack to show all available payment options."
                    : value === "wallet"
                      ? walletLoading && !walletIsGuest ? "Checking your balance…" : checkoutWallet
                        ? `Available balance ${zar(walletIsGuest ? 0 : checkoutWallet.balanceCents)}${walletInsufficient ? " · Add funds to use wallet" : ""}`
                        : "Wallet balance is unavailable."
                    : value === "cash_delivery"
                      ? "Pay cash to the driver when your delivery arrives."
                      : savedCards.length
                        ? "Choose a saved card or add a new one."
                        : "Enter card details securely through Paystack.";
                const selected = value === "card" ? paymentOption === "card" || paymentOption === "saved_card" : paymentOption === value;
                return <button type="button" key={value} role="radio" aria-checked={selected} disabled={value === "wallet" && (walletLoading || !checkoutWallet || !quote || walletInsufficient)} onClick={() => setPaymentOption(value)} className={`cm-pay-row ${selected ? "is-selected" : ""}`}>
                  <span className="cm-pay-icon">{value === "apple_pay" ? Icon.applePay : value === "google_pay" ? Icon.googlePay : value === "pay_online" || value === "wallet" ? Icon.bank : value.includes("cash") ? Icon.cash : Icon.card}</span>
                  <span className="cm-pay-copy"><strong>{title}</strong><small>{description}</small></span>
                  <i className="cm-pay-radio" aria-hidden />
                </button>;
              })}
            </div>
            {walletLoadError && <p className="cm-cart-warning" role="alert">{walletLoadError} Wallet payments are unavailable right now.</p>}
            {paymentOption === "wallet" && checkoutWallet && payableTotalCents !== null && checkoutWallet.balanceCents < payableTotalCents
              && <Link className="cm-settings-inline mt-3 inline-flex" href="/account/wallet">Add funds to your Fetcha wallet</Link>}
            {(paymentOption === "card" || paymentOption === "saved_card") && <div className="cm-pay-panel">
              {savedCards.length > 0 && <div className="cm-saved-cards">
                {savedCards.map((card) => <button type="button" key={card.id} className={`cm-saved-card ${paymentOption === "saved_card" && savedPaymentMethodId === card.id ? "is-selected" : ""}`} onClick={() => { setSavedPaymentMethodId(card.id); setPaymentOption("saved_card"); }}>
                  <span><b>{card.nickname} ·••• {card.last4}</b><small>{card.brand ?? "Card"}{card.exp_month && card.exp_year ? ` · Exp ${card.exp_month}/${card.exp_year}` : ""}</small></span>
                  <i className="cm-pay-radio" aria-hidden />
                </button>)}
                <button type="button" className="cm-pay-new-card" onClick={() => setPaymentOption("card")}>Use a new card</button>
              </div>}
              <label className="cm-form-field">Card nickname (optional)<input className="cm-input" maxLength={40} value={cardNickname} onChange={(event) => setCardNickname(event.target.value)} placeholder="e.g. My FNB card" /></label>
              <label className="cm-pay-save"><input type="checkbox" checked={saveCard} onChange={(event) => setSaveCard(event.target.checked)} /><span>Save this card for next time. Paystack securely stores the reusable authorization.</span></label>
              <p className="cm-co-secure">{Icon.lock}You will enter card details on Paystack. Fetcha never stores your PAN or CVV.</p>
            </div>}
            {paymentOption === "cash_delivery"
              ? <p className="cm-co-secure">{Icon.lock}Pay cash to the driver after delivery. Card payments are made online through Paystack.</p>
              : paymentOption === "wallet"
                ? <p className="cm-co-secure">{Icon.lock}Your Fetcha wallet will be charged securely when you place the order.</p>
                : <p className="cm-co-secure">{Icon.lock}Online payments are verified by Paystack before the order is accepted.</p>}
          </section>
        </div>

        {/* Summary */}
        <aside className="cm-checkout-summary cm-co-summary">
          <h2>Summary</h2>
          {fulfilment === "delivery" && <DriverTipSelector value={tipSelection} onChange={setTipSelection} onValidityChange={setTipValid} />}
          <div className="cm-co-sum">
            <div><span>Products</span><span>{zar(subtotalCents)}</span></div>
            {quote && quote.discountCents > 0 && <div className="is-saving"><span>Promotions</span><span>−{zar(quote.discountCents)}</span></div>}
            <div className="is-bold"><span>Subtotal</span><span>{zar((quote?.subtotalCents ?? subtotalCents) - (quote?.discountCents ?? 0))}</span></div>
            <div className="cm-co-rule" />
            {quote && <div><span>{fulfilment === "delivery" ? "Delivery" : "Collection"}</span><span>{fulfilment === "collection" || !quote.deliveryFeeCents ? "Free" : zar(quote.deliveryFeeCents)}</span></div>}
            {quote && <div><span>Service fee</span><span>{zar(quote.serviceFeeCents)}</span></div>}
            {quote && fulfilment === "delivery" && <div><span>Driver tip</span><span>{zar(tipAmountCents)}</span></div>}
            {quote && <div className="cm-co-rule" />}
            {quote && <div className="is-total"><span>Total to pay</span><span>{zar(payableTotalCents!)}</span></div>}
          </div>
          {quote && quote.discountCents > 0 && <div className="cm-co-savebar"><i>{Icon.check}</i><span>You&apos;re saving <b>{zar(quote.discountCents)}</b> on this order</span></div>}
          {quoteError && <p className="cm-cart-warning" role="status">{quoteError}</p>}
          {quote && quote.minimumOrderViolations.length > 0 && <div className="cm-cart-warning" role="alert">
            {quote.minimumOrderViolations.map((violation) => <p key={violation.vendorId}>Add {zar(violation.shortfallCents)} more to {violation.businessName} to reach its {zar(violation.minimumOrderCents)} minimum order.</p>)}
          </div>}
          {!quoteError && !quote && <p className="cm-summary-note">Checking prices, stock{fulfilment === "delivery" ? " and delivery fees" : ""}…</p>}
          {requiresAgeConfirmation && <label className="cm-consent cm-age-confirmation">
            <input required type="checkbox" checked={ageConfirmed} onChange={(event) => setAgeConfirmed(event.target.checked)} />
            <span>I confirm I am 18 or older. My ID will be checked on delivery for restricted items.</span>
          </label>}
          <label className="cm-consent"><input required type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} /><span>I agree to the <Link href={publicAppUrl("/#/privacy/customers")}>customer privacy notice</Link> and consent to using my details, including WhatsApp order updates to the number above, to fulfil this order.</span></label>
          {error && <p role="alert" className="cm-form-error cm-checkout-desktop-error">{error}</p>}
          <button aria-busy={busy} disabled={blocked} className="cm-button cm-checkout-button cm-checkout-desktop-submit">
            {busy ? "Processing…" : walletLabel
              ? <span className="cm-co-btn-label">{paymentOption === "apple_pay" ? Icon.applePay : Icon.googlePay}{scheduledShop ? "Schedule & pay with" : "Pay with"} {walletLabel}</span>
              : online ? <span className="cm-co-btn-label">{Icon.lock}{scheduledShop ? "Schedule & pay" : `Pay ${total ?? ""}`}</span>
                : <span>Place order{total ? ` · ${total}` : ""}</span>}
          </button>
        </aside>
      </div>
      <div className="cm-checkout-mobile-bar">
        {error && <p role="alert" className="cm-form-error cm-checkout-mobile-error">{error}</p>}
        <button type="submit" className="cm-button" aria-busy={busy} disabled={blocked}><span className="cm-co-btn-label">{busy ? "Processing…" : walletLabel
        ? <>{paymentOption === "apple_pay" ? Icon.applePay : Icon.googlePay}{scheduledShop ? "Schedule & pay with" : "Pay with"} {walletLabel}</>
        : online ? <>{Icon.lock}{scheduledShop ? "Schedule & pay" : "Pay now"}</> : "Place order"}</span><strong>{total ?? "Price at checkout"}</strong></button></div>
    </form>
    {mapOpen && <DeliveryLocationPicker
      initialPoint={location}
      initialLabel={location?.label === "Pin set on map" ? "" : location?.label ?? ""}
      initialAccuracy={location?.accuracy}
      onClose={() => setMapOpen(false)}
      onConfirm={confirmDeliveryPin}
    />}
    </>
  );
}