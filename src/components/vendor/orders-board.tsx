"use client";

import { useEffect, useState } from "react";
import { useCallback } from "react";
import Image from "next/image";
import Link from "next/link";
import { zar } from "@/lib/money";
import { displayProductName } from "@/lib/product-display";
import { formatOrderNumber } from "@/lib/order-number";
import { optionSummary, type OptionSnapshot } from "@/lib/product-options";
import { isSameSouthAfricanDay } from "@/lib/south-africa-date";
import { useRealtimeRow } from "@/lib/realtime/useRealtimeRow";
import { googleMapsNavigationUrl } from "@/lib/navigation";
import { Loader } from "@/components/ui/loader";

type CheckoutGroup = { contact_name: string; payment_method: string; payment_status: string };
type Dropoff = { lat: number; lng: number; delivery_landmark: string | null; delivery_note: string | null };
export type VendorDemoOrder = { id: string; number: number; service_number?: string | null; status: string; fulfilment: string; total_cents: number; payment_method?: string; payment_option?: string; payment_status?: string; amount_received?: number; payshap_reference?: string | null; payshap_recipient_name?: string | null; payshap_recipient_shap_id?: string | null; payshap_expires_at?: string | null; created_at: string; delivered_at?: string | null; ready_eta: string | null; ready_at: string | null; prep_minutes: number; is_immediate: boolean; is_shop_order?: boolean; handoverPin?: string | null; dropoff?: Dropoff | null; checkout_groups?: CheckoutGroup | CheckoutGroup[] | null; order_items: { id?: string; name_snapshot: string; quantity: number; line_total_cents: number; options_snapshot?: OptionSnapshot[] | null; fulfillment_status?: "pending" | "found" | "not_found"; found_qty?: number | null; checked_at?: string | null; image_url?: string | null }[] };

const tabs = [
  ["new", "New", ["confirmed", "awaiting_payment_confirmation", "awaiting_vendor"]],
  ["preparing", "Preparing", ["preparing"]],
  ["ready", "Ready", ["ready"]],
  ["in_delivery", "With driver", ["picked_up", "out_for_delivery"]],
  ["completed", "Completed today", ["delivered", "collected"]],
  ["history", "History", ["delivered", "collected", "declined", "cancelled", "expired", "no_show"]],
] as const;
const LABEL: Record<string, string> = { confirmed: "Confirmed · payment at delivery", awaiting_payment_confirmation: "Awaiting PayShap confirmation", awaiting_vendor: "New order", preparing: "Preparing", ready: "Ready", picked_up: "Picked up", out_for_delivery: "Out for delivery", delivered: "Completed", collected: "Completed", declined: "Declined", cancelled: "Cancelled", expired: "Expired", no_show: "No-show" };
const EMPTY: Record<string, [string, string]> = {
  new: ["No new orders", "New orders appear here. Keep the app open while you are trading."],
  preparing: ["Nothing being prepared", "Accepted orders show here until you mark them ready."],
  ready: ["No orders waiting", "Ready orders wait here for the driver or customer."],
  in_delivery: ["No orders with a driver", "Orders stay here after pickup until the driver completes delivery."],
  completed: ["No completed orders today", "Delivered and collected orders for today will appear here."],
  history: ["No history yet", "Completed orders will appear here."],
};
const ago = (iso: string) => { const m = Math.max(0, (Date.now() - new Date(iso).getTime()) / 60000); return m < 1 ? "Just now" : m < 60 ? `${Math.round(m)} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(iso).toLocaleDateString("en-ZA", { day: "numeric", month: "short" }); };

export function VendorOrdersBoard({ readOnly = false, initialOrders = [], vendorDepartment = "" }: { readOnly?: boolean; initialOrders?: VendorDemoOrder[]; vendorDepartment?: string }) {
  const [orders, setOrders] = useState<VendorDemoOrder[]>(initialOrders);
  const [vendorId, setVendorId] = useState<string | null>(null);
  const [department, setDepartment] = useState(vendorDepartment);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(!readOnly);
  const [tab, setTab] = useState<(typeof tabs)[number][0]>("new");
  const [busyOrders, setBusyOrders] = useState<Record<string, string>>({});
  const reload = useCallback(() => fetch("/api/vendor/orders", { cache: "no-store" }).then(async (response) => {
    const body = await response.json() as { orders?: VendorDemoOrder[]; vendorId?: string; vendorDepartment?: string; error?: string };
    if (!response.ok) throw new Error(body.error ?? "Could not load orders.");
    setOrders(body.orders ?? []);
    setVendorId(body.vendorId ?? null);
    setDepartment(body.vendorDepartment ?? vendorDepartment);
    setError("");
  }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load orders.")).finally(() => setLoading(false)), [vendorDepartment]);
  const vendorOrdersFilter = vendorId ? `vendor_id=eq.${vendorId}` : undefined;
  useRealtimeRow({ table: "orders", filter: vendorOrdersFilter, onChange: reload, enabled: !readOnly && Boolean(vendorId) });
  useEffect(() => { if (readOnly) return; void reload(); }, [readOnly, reload]);
  async function act(orderId: string, action: string, pin?: string) {
    if (readOnly || busyOrders[orderId]) return;
    setBusyOrders((current) => ({ ...current, [orderId]: action }));
    setError("");
    try {
      const response = await fetch("/api/vendor/orders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderId, action, ...(pin ? { pin } : {}) }) });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not update order.");
      await reload();
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "Could not update order.";
      await reload();
      setError(message);
    } finally {
      setBusyOrders((current) => {
        const next = { ...current };
        delete next[orderId];
        return next;
      });
    }
  }

  async function confirmPayShap(orderId: string, action: "confirm" | "not_received") {
    if (readOnly || busyOrders[orderId]) return;
    setBusyOrders((current) => ({ ...current, [orderId]: action }));
    setError("");
    try {
      const response = await fetch("/api/vendor/payshap/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId, action }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not update PayShap payment.");
      await reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update PayShap payment.");
    } finally {
      setBusyOrders((current) => {
        const next = { ...current };
        delete next[orderId];
        return next;
      });
    }
  }

  async function confirmPayment(orderId: string, outcome: "paid" | "partially_paid" | "not_collected") {
      if (readOnly || busyOrders[orderId]) return;
      const method = window.prompt("Payment method received: cash or card");
      if (outcome !== "not_collected" && (method !== "cash" && method !== "card")) return;
      const amountText = outcome === "not_collected" ? "0" : window.prompt("Amount received (R)");
      const amountReceived = Math.round(Number(amountText) * 100);
      if (outcome !== "not_collected" && (!Number.isFinite(amountReceived) || amountReceived <= 0)) return;
      const changeGiven = method === "cash" && outcome !== "not_collected"
        ? Math.round(Number(window.prompt("Change given (R), or 0") ?? 0) * 100)
        : 0;
      const note = window.prompt(outcome === "not_collected" ? "Reason payment was not collected" : outcome === "partially_paid" ? "Reason for the short payment" : "Payment note (optional)")?.trim() ?? "";
      if ((outcome === "not_collected" || outcome === "partially_paid") && note.length < 3) return;
      const receiptReference = method === "card" ? window.prompt("Terminal receipt/reference (optional)")?.trim() || undefined : undefined;
      setBusyOrders((current) => ({ ...current, [orderId]: "payment" }));
      setError("");
      try {
        const response = await fetch(`/api/orders/${orderId}/payment`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            outcome,
            method: method === "cash" || method === "card" ? method : undefined,
            amountReceived,
            changeGiven,
            note: note || undefined,
            receiptReference,
          }),
        });
        const body = await response.json() as { error?: string };
        if (!response.ok) throw new Error(body.error ?? "Could not confirm payment.");
        await reload();
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "Could not confirm payment.");
      } finally {
        setBusyOrders((current) => {
          const next = { ...current };
          delete next[orderId];
          return next;
        });
    }
  }

  async function updateChecklistItem(orderId: string, itemId: string, operation: "found" | "not_found") {
    if (readOnly || busyOrders[orderId]) return;
    setBusyOrders((current) => ({ ...current, [orderId]: `item:${itemId}:${operation}` }));
    setError("");
    try {
      const response = await fetch("/api/vendor/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId, action: "item", itemId, operation }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not update this item.");
      await reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update this item.");
    } finally {
      setBusyOrders((current) => {
        const next = { ...current };
        delete next[orderId];
        return next;
      });
    }
  }

  const inTab = (key: string) => {
    const statuses = tabs.find((candidate) => candidate[0] === key)![2] as readonly string[];
    const filtered = orders.filter((order) => statuses.includes(order.status));
    return key === "completed" ? filtered.filter((order) => isSameSouthAfricanDay(order.delivered_at)) : filtered;
  };
  const list = inTab(tab).sort((left, right) => {
    if (tab !== "completed") return 0;
    return new Date(right.delivered_at ?? right.created_at).getTime() - new Date(left.delivered_at ?? left.created_at).getTime();
  });

  return <div className="vendor-orders-board">
    <div className="vendor-seg" role="tablist">{tabs.map(([key, label]) => { const n = key === "history" ? 0 : inTab(key).length; return <button key={key} role="tab" aria-selected={tab === key} className={tab === key ? "on" : ""} onClick={() => setTab(key)}>{label}{n > 0 && <i className={key === "new" ? "hot" : ""}>{n}</i>}</button>; })}</div>
    {error && <p role="alert" className="fm-snackbar fm-snackbar--error">{error}</p>}
    {loading && <Loader size={72} label="Loading orders…" className="fm-loader--block" />}
    {!loading && !list.length && <div className="vendor-empty"><h3>{EMPTY[tab][0]}</h3><p>{EMPTY[tab][1]}</p></div>}
    {list.map((order) => {
      const g = Array.isArray(order.checkout_groups) ? order.checkout_groups[0] : order.checkout_groups;
      const manual = ["cash_delivery", "card_delivery", "cash_collection", "card_collection"].includes(order.payment_option ?? "");
      const isShop = department === "shop" || order.is_shop_order === true || order.service_number?.startsWith("FS");
      const checkedItems = order.order_items.filter((item) => item.fulfillment_status && item.fulfillment_status !== "pending").length;
      const checklistComplete = checkedItems === order.order_items.length && order.order_items.length > 0;
      return <article key={order.id} className={`oc ${order.status}`}>
        <div className="oc-h"><span className="oc-id">Order #{formatOrderNumber(order)}</span><span className="oc-st">{LABEL[order.status] ?? order.status}</span></div>
        <div className="oc-sub">{g?.contact_name} · {ago(order.created_at)}</div>
        <div className="oc-meta"><span>{order.fulfilment === "delivery" ? "Delivery" : "Collection"}</span>{manual ? <span className={order.payment_status === "paid" ? "ok" : "due"}>{order.payment_status === "paid" ? "Paid at handoff" : order.payment_status?.replaceAll("_", " ")}</span> : <span className="ok">{g?.payment_status === "paid" ? "Paid online" : g?.payment_status}</span>}</div>
        {order.status === "awaiting_payment_confirmation" && order.payment_option === "payshap" && <div className="oc-sub" style={{ marginTop: 10 }}>
          <strong>Verify payment of {zar(order.total_cents)}</strong>
          <br />Reference: <b>{order.payshap_reference}</b>
          <br /><small>Check your banking app. Never accept screenshots.</small>
          <div className="acts one" style={{ marginTop: 10 }}>
            <button className="btn green" disabled={Boolean(busyOrders[order.id])} onClick={() => void confirmPayShap(order.id, "confirm")}>Payment confirmed</button>
            <button className="btn btn-secondary" style={{ marginTop: 10 }} disabled={Boolean(busyOrders[order.id])} onClick={() => void confirmPayShap(order.id, "not_received")}>Not received</button>
          </div>
        </div>}
        {order.fulfilment === "delivery" && order.dropoff && <div className="oc-sub">
          <strong>Delivery:</strong> {order.dropoff.delivery_landmark || "Customer pin"}
          {order.dropoff.delivery_note && <><br />{order.dropoff.delivery_note}</>}
          <br /><a href={googleMapsNavigationUrl(order.dropoff.lat, order.dropoff.lng)} target="_blank" rel="noreferrer">Navigate</a>
        </div>}
        {isShop
          ? <details className="oc-shop-checklist" open={order.status === "preparing" ? true : undefined}>
            <summary><span>Shopping checklist</span><small>{checkedItems} / {order.order_items.length} checked</small></summary>
            <div className="oc-shop-checklist-items">
              {order.order_items.map((item, i) => {
                const status = item.fulfillment_status ?? "pending";
                const isBusy = Boolean(busyOrders[order.id]);
                return <div className={`oc-shop-item is-${status}`} key={item.id ?? `${item.name_snapshot}-${i}`}>
                  <span className="oc-shop-item-image" aria-hidden="true">
                    {item.image_url ? <Image src={item.image_url} alt="" width={64} height={64} unoptimized /> : <span>□</span>}
                  </span>
                  <div className="oc-shop-item-copy">
                    <b>{displayProductName(item.name_snapshot)}</b>
                    <small>Quantity: {item.quantity}</small>
                    {status !== "pending" && <span className="oc-shop-item-status">{status === "found" ? "✓ Found" : "! Not found"}</span>}
                  </div>
                  {!readOnly && ["preparing", "ready"].includes(order.status) && item.id && status === "pending" && <div className="oc-shop-item-actions">
                    <button type="button" disabled={isBusy} onClick={() => void updateChecklistItem(order.id, item.id!, "found")}>Found</button>
                    <button type="button" disabled={isBusy} onClick={() => void updateChecklistItem(order.id, item.id!, "not_found")}>Not found</button>
                  </div>}
                </div>;
              })}
            </div>
          </details>
          : <div className="oc-items">{order.order_items.map((item, i) => { const options = optionSummary(item.options_snapshot ?? []); return <div key={`${item.name_snapshot}-${i}`}><span className="q">{item.quantity}</span><span>{displayProductName(item.name_snapshot)}{options && <small className="oc-item-options">{options}</small>}</span></div>; })}</div>}
        <div className="oc-foot"><span>Total</span><b>{zar(order.total_cents)}</b></div>
        {!readOnly && <Link className="vendor-order-help" href={`/vendor/help/new?orderId=${order.id}`}>Report a problem</Link>}
        {!readOnly && (order.status === "confirmed" || order.status === "awaiting_vendor" || order.status === "preparing" || order.status === "ready") && <div className="oc-b">
          {order.status === "ready" && order.handoverPin && <div className="rcode"><small>{order.fulfilment === "delivery" ? "DRIVER CODE · CHECK THE DRIVER'S PHONE" : "CUSTOMER COLLECTION CODE"}</small><b>{order.handoverPin.slice(0, 3)} {order.handoverPin.slice(3)}</b></div>}
          {(order.status === "confirmed" || order.status === "awaiting_vendor") && <div className="acts">
            <button className="btn btn-secondary" aria-busy={busyOrders[order.id] === "decline"} disabled={Boolean(busyOrders[order.id])} onClick={() => void act(order.id, "decline")}>{busyOrders[order.id] === "decline" ? "Declining…" : "Decline"}</button>
            <button className="btn btn-primary" aria-busy={busyOrders[order.id] === "accept"} disabled={Boolean(busyOrders[order.id])} onClick={() => void act(order.id, "accept")}>{busyOrders[order.id] === "accept" ? "Accepting…" : isShop ? "Accept · Start checklist" : `Accept · ${order.is_immediate ? "Ready now" : "20 min"}`}</button>
          </div>}
          {order.status === "preparing" && <div className="acts one">
            {isShop && !checklistComplete && <small className="oc-shop-checklist-required">Check every item as found or not found before marking this order ready.</small>}
            <button className="btn btn-primary" aria-busy={busyOrders[order.id] === "ready"} disabled={Boolean(busyOrders[order.id]) || (isShop && !checklistComplete)} onClick={() => void act(order.id, "ready")}>{busyOrders[order.id] ? "Updating…" : "Mark as ready"}</button>
          </div>}
          {order.status === "ready" && order.fulfilment === "collection" && <div className="acts one">
            {manual && order.payment_status !== "paid" && <>
              <button className="btn green" disabled={Boolean(busyOrders[order.id])} onClick={() => void confirmPayment(order.id, "paid")}>Confirm payment</button>
              <button className="btn btn-secondary" style={{ marginTop: 10 }} disabled={Boolean(busyOrders[order.id])} onClick={() => void confirmPayment(order.id, "not_collected")}>Payment not collected</button>
            </>}
            <button className="btn green" aria-busy={busyOrders[order.id] === "collected"} disabled={Boolean(busyOrders[order.id])} onClick={() => { const pin = window.prompt("Optional: enter the customer's code."); if (pin !== null) void act(order.id, "collected", pin.trim() || undefined); }}>{busyOrders[order.id] === "collected" ? "Confirming handover…" : "Handed to customer"}</button>
            {order.ready_at && Date.now() - new Date(order.ready_at).getTime() >= 45 * 60_000 && <button className="btn btn-secondary" style={{ marginTop: 10 }} aria-busy={busyOrders[order.id] === "no_show"} disabled={Boolean(busyOrders[order.id])} onClick={() => { if (window.confirm("Mark as not collected? You will still be paid if the customer paid online.")) void act(order.id, "no_show"); }}>{busyOrders[order.id] === "no_show" ? "Updating…" : "No-show"}</button>}
          </div>}
        </div>}
      </article>;
    })}
  </div>;
}