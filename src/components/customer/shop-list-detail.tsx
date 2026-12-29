"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { CustomerHeader } from "./customer-header";
import { ensureCustomerSession } from "@/lib/customer-session";
import { zar } from "@/lib/money";
import { Loader } from "@/components/ui/loader";
import { ShopListStepper } from "./shop-list-stepper";
import { usePolling } from "@/lib/polling/usePolling";
import { useRealtimeRow } from "@/lib/realtime/useRealtimeRow";
import { shopListTracking } from "@/lib/shop-list-tracking";
import {
  DEFAULT_DRIVER_TIP_RAND,
  DRIVER_TIP_PRESET_RAND,
  wholeRandTipCents,
  type DriverTipSelection,
} from "@/lib/driver-tips";
import { DriverTipSelector } from "./driver-tip-selector";

type Item = {
  id: string;
  group_id: string | null;
  name: string;
  quantity: number;
  note: string | null;
  is_priority: boolean;
  status: string;
  found_qty: number | null;
  found_price_cents: number | null;
  alternative_status: string;
  alternative_text: string | null;
  alternative_price_cents: number | null;
  image_url: string | null;
  shop_catalogue_products: { name: string; brand: string | null; size_label: string | null; price_cents: number } | null;
};
type Group = { id: string; name: string; sort_order: number; is_priority: boolean };
type List = {
  id: string;
  name: string;
  kind: string;
  status: string;
  budget_cents: number | null;
  delivery_lat: number | null;
  delivery_lng: number | null;
  holding_cents: number;
  subtotal_cents: number;
  fee_cents: number;
  total_cents: number;
  tip_amount: number;
  refunded_cents: number;
  delivery_address_text: string | null;
  payment_status: string;
  paid_at: string | null;
  payment_option: string | null;
  cash_enabled: boolean;
  wallet_balance_cents: number;
  shop_runs: {
    id: string;
    status: string;
    driver_id: string | null;
    claim_expires_at: string | null;
    driver_arrived_at?: string | null;
    delivery_pin?: string | null;
    driver_contact?: { full_name: string | null; phone_e164: string | null } | null;
    driver_location?: { lat: number; lng: number; last_seen_at: string } | null;
  }[];
  shop_list_groups: Group[];
  shop_list_items: Item[];
};

function ShopListItemStatus({ item }: { item: Item }) {
  const foundCount = item.found_qty ?? 0;
  const hasFoundStatus = item.status === "found" || item.status === "substituted";
  const complete = hasFoundStatus && foundCount >= item.quantity;
  const label = hasFoundStatus
    ? `${item.status === "substituted" ? "Substituted · " : "Found · "}${foundCount} of ${item.quantity}`
    : item.status.replaceAll("_", " ");

  return <span className={`cm-shoplist-item-status${complete ? " is-complete" : ""}`}>
    {complete && <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m4 10 4 4 8-8" /></svg>}
    {label}
  </span>;
}

export function ShopListDetail({ listId, initialWarning = "", paymentMessage = "" }: {
  listId: string;
  initialWarning?: string;
  paymentMessage?: string;
}) {
  const [list, setList] = useState<List | null>(null);
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [notice, setNotice] = useState(initialWarning || paymentMessage);
  const [paymentOption, setPaymentOption] = useState<"wallet" | "card" | "pay_online">("wallet");
  const [tipSelection, setTipSelection] = useState<DriverTipSelection>({
    amountCents: wholeRandTipCents(DEFAULT_DRIVER_TIP_RAND),
    custom: false,
  });
  const [tipValid, setTipValid] = useState(true);
  const [busy, setBusy] = useState(false);
  const [sessionReady, setSessionReady] = useState(false);
  const idempotencyKey = useRef<string | null>(null);
  const loadVersion = useRef(0);
  const tipInitialized = useRef(false);

  const load = useCallback(async (signal?: AbortSignal) => {
    const requestVersion = ++loadVersion.current;
    const response = await fetch(`/api/shop-lists/${listId}`, { cache: "no-store", signal });
    const body = await response.json() as { list?: List; error?: string };
    if (!response.ok || !body.list) throw new Error(body.error ?? "Could not load this Shop List.");
    if (signal?.aborted || requestVersion !== loadVersion.current) return;
    const loadedList = body.list;
    if (!tipInitialized.current) {
      const storedTipCents = Math.round(Number(loadedList.tip_amount ?? 0) * 100);
      if (storedTipCents > 0) {
        setTipSelection({
          amountCents: storedTipCents,
          custom: !DRIVER_TIP_PRESET_RAND.some((amount) => wholeRandTipCents(amount) === storedTipCents),
        });
      }
      tipInitialized.current = true;
    }
    setList(loadedList);
    const storedTipCents = Math.round(Number(loadedList.tip_amount ?? 0) * 100);
    const checkoutTipCents = storedTipCents || wholeRandTipCents(DEFAULT_DRIVER_TIP_RAND);
    const checkoutTotalCents = loadedList.total_cents - storedTipCents + checkoutTipCents;
    setPaymentOption((current) => current === "wallet" && loadedList.wallet_balance_cents < checkoutTotalCents ? "card" : current);
  }, [listId]);

  const canEditList = list?.status === "draft";

  useEffect(() => {
    let active = true;
    void ensureCustomerSession().then(() => {
      if (active) setSessionReady(true);
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : "Could not load this Shop List.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);

  const refreshList = useCallback(async (signal?: AbortSignal) => {
    try {
      await load(signal);
      if (!signal?.aborted) setError("");
    } catch (reason) {
      if (!signal?.aborted) setError(reason instanceof Error ? reason.message : "Could not load this Shop List.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [load]);
  const refreshFromRealtime = useCallback(() => {
    void refreshList();
  }, [refreshList]);
  useRealtimeRow({
    table: "shop_lists",
    filter: `id=eq.${listId}`,
    onChange: refreshFromRealtime,
    enabled: sessionReady,
  });
  useRealtimeRow({
    table: "shop_runs",
    filter: `list_id=eq.${listId}`,
    onChange: refreshFromRealtime,
    enabled: sessionReady,
  });
  useRealtimeRow({
    table: "shop_list_items",
    filter: `list_id=eq.${listId}`,
    onChange: refreshFromRealtime,
    enabled: sessionReady,
  });
  usePolling(refreshList, 10_000, sessionReady);

  const refreshItemProgress = useCallback(async (signal: AbortSignal) => {
    try {
      const response = await fetch(`/api/shop-lists/${listId}/items`, { cache: "no-store", signal });
      const body = await response.json() as { items?: Pick<Item, "id" | "status" | "found_qty" | "found_price_cents" | "alternative_status" | "alternative_text" | "alternative_price_cents">[]; error?: string };
      if (!response.ok || !body.items) throw new Error(body.error ?? "Could not refresh Shop List items.");
      if (signal.aborted) return;
      const latestById = new Map(body.items.map((item) => [item.id, item]));
      setList((current) => current ? {
        ...current,
        shop_list_items: current.shop_list_items.map((item) => {
          const latest = latestById.get(item.id);
          return latest ? { ...item, ...latest } : item;
        }),
      } : current);
    } catch (reason) {
      if (!signal.aborted) setError(reason instanceof Error ? reason.message : "Could not refresh Shop List items.");
    }
  }, [listId]);
  usePolling(refreshItemProgress, 10_000, sessionReady && Boolean(list), false);

  useEffect(() => {
    if (!canEditList) return;
    let active = true;
    async function saveSelectedAddress(event: Event) {
      const detail = (event as CustomEvent<{ lat?: number; lng?: number; label?: string }>).detail;
      if (!detail || !Number.isFinite(detail.lat) || !Number.isFinite(detail.lng)) return;
      try {
        const response = await fetch(`/api/shop-lists/${listId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            deliveryLat: detail.lat,
            deliveryLng: detail.lng,
            deliveryAddressText: detail.label?.trim() || "Selected delivery address",
          }),
        });
        const body = await response.json() as { error?: string };
        if (!response.ok) throw new Error(body.error ?? "Could not save your delivery address.");
        if (!active) return;
        setSubmitError("");
        await load();
      } catch (reason) {
        if (active) setSubmitError(reason instanceof Error ? reason.message : "Could not save your delivery address.");
      }
    }
    window.addEventListener("freshmade:location-updated", saveSelectedAddress);
    return () => {
      active = false;
      window.removeEventListener("freshmade:location-updated", saveSelectedAddress);
    };
  }, [canEditList, listId, load]);

  async function retryLoad() {
    setRetrying(true);
    try {
      await ensureCustomerSession();
      setSessionReady(true);
      await load();
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load this Shop List.");
    } finally {
      setRetrying(false);
    }
  }

  async function rejectMatch(itemId: string) {
    setError("");
    try {
      const response = await fetch(`/api/shop-lists/${listId}/items/${itemId}/match`, { method: "PATCH" });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not remove this catalogue match.");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not remove this catalogue match.");
    }
  }

  async function decideAlternative(itemId: string, approved: boolean, priceCents?: number) {
    setError("");
    try {
      const response = await fetch(`/api/shop-lists/${listId}/items/${itemId}/alternative`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ approved, priceCents }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not save your decision.");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save your decision.");
    }
  }

  async function submitRequest() {
    if (!list) return;
    if (!list.delivery_address_text || list.delivery_lat === null || list.delivery_lng === null) {
      setSubmitError("Choose a delivery address before submitting your list.");
      window.dispatchEvent(new CustomEvent("freshmade:open-addresses"));
      return;
    }
    setBusy(true);
    setError("");
    setSubmitError("");
    setNotice("");
    idempotencyKey.current ??= crypto.randomUUID();
    try {
      const response = await fetch(`/api/shop-lists/${listId}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idempotencyKey: idempotencyKey.current }),
      });
      const body = await response.json() as { error?: string; status?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not submit your request.");
      loadVersion.current += 1;
      setList((current) => current ? { ...current, status: "submitted" } : current);
      setNotice("Your list was submitted. We’ll notify you when a shopper accepts it.");
      idempotencyKey.current = null;
      try {
        await load();
      } catch (reason) {
        setSubmitError(`Your list was submitted, but we couldn’t refresh its status. ${reason instanceof Error ? reason.message : "Try refreshing the page."}`);
      }
    } catch (reason) {
      setSubmitError(reason instanceof Error ? reason.message : "Could not submit your request.");
    } finally {
      setBusy(false);
    }
  }

  async function payAfterClaim() {
    setBusy(true);
    setError("");
    idempotencyKey.current ??= crypto.randomUUID();
    let shouldResetKey = false;
    try {
      const response = await fetch(`/api/shop-lists/${listId}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          paymentOption,
          idempotencyKey: idempotencyKey.current,
          tipAmount: tipSelection.amountCents / 100,
        }),
      });
      shouldResetKey = !response.ok;
      const body = await response.json() as { error?: string; redirectUrl?: string; status?: string; code?: string; totalCents?: number; tipAmount?: number };
      if (body.code === "wallet_insufficient") setPaymentOption("card");
      if (!response.ok) throw new Error(body.error ?? "Could not start payment.");
      if (body.redirectUrl) {
        window.location.assign(body.redirectUrl);
        return;
      }
      if (body.status === "paid") {
        setList((current) => current ? {
          ...current,
          payment_status: "paid",
          payment_option: paymentOption,
          paid_at: current.paid_at ?? new Date().toISOString(),
          total_cents: body.totalCents ?? current.total_cents,
          tip_amount: body.tipAmount ?? current.tip_amount,
        } : current);
        setNotice("Payment received. Your shopper can now start.");
        idempotencyKey.current = null;
        try {
          await load();
        } catch (reason) {
          setError(`Payment was received, but we couldn’t refresh your Shop List. ${reason instanceof Error ? reason.message : "Refresh the page to see the latest status."}`);
        }
        return;
      }
      if (body.status !== "processing") throw new Error("The payment response did not confirm a payable status.");
      setNotice("Payment is processing. We’ll update your Shop List when it clears.");
      await load();
    } catch (reason) {
      if (shouldResetKey) idempotencyKey.current = null;
      setError(reason instanceof Error ? reason.message : "Could not start payment.");
    } finally {
      setBusy(false);
    }
  }

  async function saveGroups(nextGroups: Group[], assignments?: Map<string, string>) {
    if (!list) return;
    setError("");
    try {
      const groups = nextGroups.map((group, index) => ({
        name: group.name,
        sortOrder: index,
        isPriority: group.is_priority,
        itemIds: list.shop_list_items
          .filter((item) => (assignments?.get(item.id) ?? item.group_id) === group.id)
          .map((item) => item.id),
      }));
      const response = await fetch(`/api/shop-lists/${listId}/groups`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groups }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not update your Shop List sections.");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update your Shop List sections.");
    }
  }

  const groups = list?.shop_list_groups.slice().sort((a, b) => a.sort_order - b.sort_order) ?? [];
  const activeRun = list?.shop_runs.find((run) => run.status !== "open") ?? list?.shop_runs[0];
  const claimExpiry = activeRun?.claim_expires_at ?? null;
  const tracking = list ? shopListTracking({
    listStatus: list.status,
    paymentStatus: list.payment_status,
    runStatus: activeRun?.status,
    claimExpiresAt: claimExpiry,
  }) : null;
  const basePayableCents = list ? list.total_cents - Math.round(Number(list.tip_amount ?? 0) * 100) : 0;
  const payableTotalCents = list ? basePayableCents + tipSelection.amountCents : 0;
  const walletCanPay = Boolean(list && list.wallet_balance_cents >= payableTotalCents);
  const currentStep = tracking?.step ?? 0;
  const trackingSteps = ["List", "Submitted", "Shopper accepted", "Payment", "Shopping", "Delivery"];
  const budgetEstimate = (list?.subtotal_cents ?? 0) + (list?.fee_cents ?? 0);
  const budgetProgress = list?.budget_cents ? Math.min(100, budgetEstimate / list.budget_cents * 100) : 0;
  return <div className="customer-app cm-shoplist-app">
    <CustomerHeader />
    <ShopListStepper currentStep={currentStep} steps={trackingSteps} />
    <main className="cm-page">
      <div className="cm-shoplist-page">
        <Link className="cm-page-back" href="/shop-lists"><span aria-hidden>{"<"}</span> Shop Lists</Link>
        {loading && <Loader size={48} label="Loading your Shop List…" className="fm-loader--block" />}
        {error && <div className="fm-snackbar fm-snackbar--error" role="alert">
          <span>{error}</span>
          {!list && <button type="button" className="cm-link-button" disabled={retrying} onClick={() => void retryLoad()}>{retrying ? "Retrying…" : "Try again"}</button>}
        </div>}
        {notice && <p className="fm-snackbar fm-snackbar--info" role="status">{notice}</p>}
        {list && <>
          <p className="cm-profile-eyebrow">{list.kind === "stokvel" ? "Stokvel list" : list.kind === "errands" ? "Errands" : "Shop List"}</p>
          <h1>{list.status === "draft" ? "Matched & grouped" : list.name}</h1>
          <p className="cm-account-subtitle">{list.status === "draft" ? `${list.name} · Matched items are grouped by aisle. Reorder sections or move items to suit how you shop.` : `Status: ${tracking?.label ?? list.status}${list.delivery_address_text ? ` · Deliver to ${list.delivery_address_text}` : ""}`}</p>
          {list.status !== "draft" && tracking && <section className="cm-shoplist-status-card" role="status" aria-live="polite">
            <strong>{tracking.label}</strong>
            <span>{tracking.detail}{claimExpiry && !tracking.claimExpired && tracking.status === "claimed"
              ? ` Pay by ${new Date(claimExpiry).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.`
              : ""}</span>
            <div className="cm-shoplist-timeline" aria-label={tracking.label}>
              {trackingSteps.map((step, index) => <i key={step} className={index <= tracking.step ? "is-on" : ""} />)}
            </div>
          </section>}
          {activeRun?.status === "out_for_delivery" && <section className="cm-shoplist-driver-tracking" aria-label="Shopper delivery tracking">
            <div className="cm-shoplist-driver-tracking-head">
              <div>
                <strong>{activeRun.driver_arrived_at ? "Your shopper is outside" : "Your shopper is on the way"}</strong>
                <span>{activeRun.driver_location
                  ? `Location updated ${new Date(activeRun.driver_location.last_seen_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
                  : "Waiting for a fresh location update."}</span>
              </div>
              {activeRun.driver_contact?.phone_e164 && <a className="cm-shoplist-driver-call" href={`tel:${activeRun.driver_contact.phone_e164}`}>
                Call {activeRun.driver_contact.full_name || "shopper"}
              </a>}
            </div>
            {activeRun.driver_location && <a className="cm-shoplist-driver-map" href={`https://www.google.com/maps/search/?api=1&query=${activeRun.driver_location.lat},${activeRun.driver_location.lng}`} target="_blank" rel="noreferrer">
              View shopper location
            </a>}
            {activeRun.delivery_pin && <div className="cm-shoplist-delivery-pin">
              <span>Delivery PIN</span>
              <strong>{activeRun.delivery_pin.slice(0, 3)} {activeRun.delivery_pin.slice(3)}</strong>
              <small>Give this code to your shopper only when your delivery arrives.</small>
            </div>}
          </section>}
          {list.status === "draft" && <section className="cm-shoplist-budget">
            <div><h2>Budget</h2><strong>{list.budget_cents === null ? "Not set" : `${zar(budgetEstimate)} of ${zar(list.budget_cents)}`}</strong></div>
            {list.budget_cents !== null && <div className={`cm-shoplist-meter${budgetEstimate > list.budget_cents ? " is-over" : ""}`}><i style={{ width: `${budgetProgress}%` }} /></div>}
            <p>{list.budget_cents === null ? "Set a budget when creating another list." : budgetEstimate > list.budget_cents
              ? `Estimated items and fees exceed your budget by ${zar(budgetEstimate - list.budget_cents)}.`
              : `${zar(list.budget_cents - budgetEstimate)} left within budget (items + fees).`}</p>
          </section>}
          {list.shop_list_items.some((item) => item.is_priority) && <section className="cm-shoplist-section">
            <h2>Priority</h2>
            {list.shop_list_items.filter((item) => item.is_priority).map((item) => <p key={`priority-${item.id}`}><strong>Priority</strong> · {item.name} × {item.quantity}</p>)}
          </section>}
          {groups.length ? groups.map((group, groupIndex) => <section className="cm-shoplist-section" key={group.id}>
            <div className="cm-shoplist-group-heading"><h2>{group.name}</h2>
              {list.status === "draft" && <div className="cm-shoplist-action-row">
                <button className="cm-button cm-button--secondary cm-button--small" type="button" disabled={groupIndex === 0} onClick={() => {
                  const reordered = groups.slice();
                  [reordered[groupIndex - 1], reordered[groupIndex]] = [reordered[groupIndex], reordered[groupIndex - 1]];
                  void saveGroups(reordered);
                }} aria-label={`Move ${group.name} section up`} title="Move section up">
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 14 6-6 6 6" /></svg>
                </button>
                <button className="cm-button cm-button--secondary cm-button--small" type="button" disabled={groupIndex === groups.length - 1} onClick={() => {
                  const reordered = groups.slice();
                  [reordered[groupIndex + 1], reordered[groupIndex]] = [reordered[groupIndex], reordered[groupIndex + 1]];
                  void saveGroups(reordered);
                }} aria-label={`Move ${group.name} section down`} title="Move section down">
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 10 6 6 6-6" /></svg>
                </button>
              </div>}
            </div>
            {list.shop_list_items.filter((item) => item.group_id === group.id).map((item) => <article className="cm-shoplist-card-row" key={item.id}>
              {item.image_url ? <Image src={item.image_url} alt="" width={64} height={64} unoptimized className="cm-shoplist-product-image" referrerPolicy="no-referrer" /> : <span className="cm-cart-circle-icon" aria-hidden="true">□</span>}
              <span className="cm-shoplist-card-row-copy">
                <strong>{item.name}{item.is_priority ? " · Priority" : ""}</strong>
                <small>Requested × {item.quantity}{item.note ? ` · ${item.note}` : ""}</small>
                {item.shop_catalogue_products && <small>{item.shop_catalogue_products.brand ?? ""} {item.shop_catalogue_products.size_label ?? ""} · {zar(item.shop_catalogue_products.price_cents)}</small>}
                {!item.shop_catalogue_products && list.status === "draft" && <small>Not in catalogue · price confirmed from receipt</small>}
                {list.status !== "draft" && <ShopListItemStatus item={item} />}
                {item.alternative_status === "requested" && <>
                  <small>Alternative: {item.alternative_text ?? "A shopper suggested an alternative"}{item.alternative_price_cents ? ` · ${zar(item.alternative_price_cents)}` : ""}</small>
                  <span className="cm-shoplist-action-row">
                    <button className="cm-button cm-button--small" type="button" onClick={() => void decideAlternative(item.id, true, item.alternative_price_cents ?? undefined)}>Approve</button>
                    <button className="cm-button cm-button--secondary cm-button--small" type="button" onClick={() => void decideAlternative(item.id, false)}>Decline</button>
                  </span>
                </>}
              </span>
              {list.status === "draft" && item.image_url && <button className="cm-link-button" type="button" onClick={() => void rejectMatch(item.id)}>Not this</button>}
              {list.status === "draft" && <label className="cm-shoplist-field cm-shoplist-move">Move to section
                <select aria-label={`Move ${item.name} to section`} value={item.group_id ?? ""} onChange={(event) => {
                  const assignments = new Map(list.shop_list_items.map((entry) => [entry.id, entry.group_id ?? ""]));
                  assignments.set(item.id, event.target.value);
                  void saveGroups(groups, assignments);
                }}>
                  {groups.map((option) => <option value={option.id} key={option.id}>{option.name}</option>)}
                </select>
              </label>}
            </article>)}
          </section>) : <section className="cm-shoplist-section">
            <h2>Items</h2>
            {list.shop_list_items.map((item) => <p key={item.id}>{item.name} × {item.quantity}</p>)}
          </section>}
          {list.status === "draft" && <section className="cm-shoplist-summary">
            <div className="cm-shoplist-sumline"><span>Matched items</span><strong>{zar(list.subtotal_cents)}</strong></div>
            <div className="cm-shoplist-sumline"><span>Holding amount</span><strong>{zar(list.holding_cents)}</strong></div>
            <div className="cm-shoplist-sumline"><span>Delivery &amp; service fees</span><strong>{zar(list.fee_cents)}</strong></div>
            <div className="cm-shoplist-sumline is-total"><span>Total</span><strong>{zar(list.total_cents)}</strong></div>
            <p className="cm-shoplist-fine">Item prices and the holding amount are confirmed at checkout after a shopper accepts.</p>
          </section>}
          {tracking?.status === "claimed" && list.payment_status !== "paid" && !tracking.claimExpired && <section className="cm-shoplist-payment">
            <h1>Payment</h1>
            <p className="cm-account-subtitle">Your shopper has accepted. Pay now so they can start shopping.</p>
            <div className="cm-shoplist-budget">
              <div><h2>Budget</h2><strong>{list.budget_cents === null ? "No budget set" : `${zar(budgetEstimate)} of ${zar(list.budget_cents)}`}</strong></div>
              {list.budget_cents !== null && <div className={`cm-shoplist-meter${budgetEstimate > list.budget_cents ? " is-over" : ""}`}><i style={{ width: `${budgetProgress}%` }} /></div>}
              <p>{list.budget_cents === null ? "Your total includes items, the holding amount and fees." : budgetEstimate > list.budget_cents
                ? `Estimated items and fees exceed your budget by ${zar(budgetEstimate - list.budget_cents)}.`
                : `${zar(list.budget_cents - budgetEstimate)} left within budget (items + fees).`}</p>
            </div>
            <h2>Pay with</h2>
            <div className="cm-shoplist-pay-options">
              <label className={paymentOption === "wallet" ? "is-selected" : ""}>
                <input type="radio" name="shop-list-payment" value="wallet" checked={paymentOption === "wallet"} disabled={!walletCanPay} onChange={() => setPaymentOption("wallet")} />
                <span><strong>Fetcha wallet</strong><small>Instant · {zar(list.wallet_balance_cents)} available</small></span>
              </label>
              <label className={paymentOption === "card" ? "is-selected" : ""}>
                <input type="radio" name="shop-list-payment" value="card" checked={paymentOption === "card"} onChange={() => setPaymentOption("card")} />
                <span><strong>Card</strong><small>Pay online by card</small></span>
              </label>
              <label className={paymentOption === "pay_online" ? "is-selected" : ""}>
                <input type="radio" name="shop-list-payment" value="pay_online" checked={paymentOption === "pay_online"} onChange={() => setPaymentOption("pay_online")} />
                <span><strong>EFT</strong><small>Electronic funds transfer</small></span>
              </label>
            </div>
            {!walletCanPay && <p className="cm-shoplist-wallet-note" role="status">
              Your wallet has {zar(list.wallet_balance_cents)}; this request costs {zar(payableTotalCents)}. <Link href="/account/wallet">Add funds</Link> or choose another payment method.
            </p>}
            <DriverTipSelector value={tipSelection} onChange={setTipSelection} onValidityChange={setTipValid} />
            <h2>Summary</h2>
            <div className="cm-shoplist-summary">
              <div className="cm-shoplist-sumline"><span>Items</span><strong>{zar(list.subtotal_cents)}</strong></div>
              <div className="cm-shoplist-sumline"><span>Holding amount</span><strong>{zar(list.holding_cents)}</strong></div>
              <div className="cm-shoplist-sumline"><span>Delivery &amp; service fees</span><strong>{zar(list.fee_cents)}</strong></div>
              <div className="cm-shoplist-sumline"><span>Driver tip</span><strong>{zar(tipSelection.amountCents)}</strong></div>
              <div className="cm-shoplist-sumline is-total"><span>Total</span><strong>{zar(payableTotalCents)}</strong></div>
              <p className="cm-shoplist-fine">The holding amount is released after your shopper confirms final prices.</p>
            </div>
          </section>}
          {list.status !== "draft" && !(tracking?.status === "claimed" && list.payment_status !== "paid" && !tracking.claimExpired) && <section className="cm-shoplist-summary">
            <div className="cm-shoplist-sumline"><span>Items</span><strong>{zar(list.subtotal_cents)}</strong></div>
            <div className="cm-shoplist-sumline"><span>Fees</span><strong>{zar(list.fee_cents)}</strong></div>
            {list.tip_amount > 0 && <div className="cm-shoplist-sumline"><span>Driver tip</span><strong>{zar(Math.round(list.tip_amount * 100))}</strong></div>}
            <div className="cm-shoplist-sumline is-total"><span>Total</span><strong>{zar(list.total_cents)}</strong></div>
            {list.refunded_cents > 0 && <div className="cm-shoplist-sumline"><span>Wallet refunds</span><strong>{zar(list.refunded_cents)}</strong></div>}
          </section>}
          {list.status === "draft" && <div className="cm-shoplist-cta">
            <div><span>{list.shop_list_items.length} item{list.shop_list_items.length === 1 ? "" : "s"}</span><span>Items {zar(list.subtotal_cents)}</span></div>
            {submitError && <p className="cm-shoplist-submit-error" role="alert">
              {submitError}
              {submitError.toLowerCase().includes("address") && <button type="button" className="cm-link-button" onClick={() => window.dispatchEvent(new CustomEvent("freshmade:open-addresses"))}>Choose delivery address</button>}
              {submitError.toLowerCase().includes("account") && <Link href="/account/sign-up">Save your customer account</Link>}
            </p>}
            <button type="button" className="cm-button cm-button--block" disabled={busy || list.shop_list_items.length === 0} onClick={() => void submitRequest()}>
              {busy ? "Submitting…" : "Submit list"}
            </button>
          </div>}
          {tracking?.status === "submitted" && <div className="cm-shoplist-cta">
            <p className="cm-shoplist-submit-confirmation" role="status">
              <strong>List submitted</strong>
              <span>Waiting for a shopper to accept. We’ll notify you when they do.</span>
            </p>
            <Link href="/shop-lists" className="cm-button cm-button--block">View my lists</Link>
          </div>}
          {tracking?.status === "claimed" && list.payment_status !== "paid" && !tracking.claimExpired && <div className="cm-shoplist-cta">
            <div><span>Total</span><span>{zar(payableTotalCents)}</span></div>
            <button type="button" className="cm-button cm-button--block" disabled={busy || !tipValid || (paymentOption === "wallet" && !walletCanPay)} onClick={() => void payAfterClaim()}>
              {busy ? "Preparing payment…" : "Pay and start shopping"}
            </button>
          </div>}
        </>}
      </div>
    </main>
  </div>;
}
