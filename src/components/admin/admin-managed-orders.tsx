"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader } from "@/components/ui/loader";
import { googleMapsNavigationUrl } from "@/lib/navigation";
import { optionSummary } from "@/lib/product-options";
import { isSameSouthAfricanDay } from "@/lib/south-africa-date";
import { usePolling } from "@/lib/polling/usePolling";
import { zar } from "@/lib/money";
import { displayProductName } from "@/lib/product-display";
import { formatOrderNumber } from "@/lib/order-number";

const tabs = [
  ["new", "New", ["confirmed", "awaiting_vendor"]],
  ["preparing", "Preparing", ["preparing"]],
  ["ready", "Ready", ["ready"]],
  ["in_delivery", "With driver", ["picked_up", "out_for_delivery"]],
  ["completed", "Completed today", ["delivered", "collected"]],
  ["history", "History", ["delivered", "collected", "declined", "cancelled", "expired", "no_show"]],
] as const;
type Tab = (typeof tabs)[number][0];
type MenuLine = { name_snapshot: string; quantity: number; line_total_cents: number; options_snapshot: Parameters<typeof optionSummary>[0] };
type Order = {
  id: string;
  number: number;
  service_number?: string | null;
  status: string;
  fulfilment: string;
  total_cents: number;
  created_at: string;
  delivered_at: string | null;
  ready_at: string | null;
  ready_eta: string | null;
  prep_minutes: number | null;
  default_prep_minutes: number;
  is_immediate: boolean;
  payment_option: string | null;
  payment_status: string | null;
  amount_received: number | null;
  vendor_id: string;
  vendor: { business_name: string } | null;
  customer: { full_name: string | null; phone_e164: string | null } | null;
  driver: { full_name?: string | null; phone_e164?: string | null; display_name?: string | null } | null;
  checkout: { contact_name: string | null; contact_phone_e164: string | null; payment_method: string | null; payment_status: string | null; service_number: string | null } | null;
  order_items: MenuLine[];
  dropoff: { lat: number; lng: number; delivery_landmark: string | null; delivery_note: string | null } | null;
  handoverPin: string | null;
};
type Action = "accept" | "decline" | "ready" | "collected" | "no_show";
const activeStatuses = ["confirmed", "awaiting_vendor", "preparing", "ready", "picked_up", "out_for_delivery"];
const historyStatuses = ["delivered", "collected", "declined", "cancelled", "expired", "no_show"];
const statusLabel: Record<string, string> = {
  confirmed: "Confirmed · payment at delivery",
  awaiting_vendor: "New order",
  preparing: "Preparing",
  ready: "Ready",
  picked_up: "Picked up",
  out_for_delivery: "Out for delivery",
  delivered: "Completed",
  collected: "Completed",
  declined: "Declined",
  cancelled: "Cancelled",
  expired: "Expired",
  no_show: "No-show",
};

export function AdminManagedOrders() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [tab, setTab] = useState<Tab>("new");
  const [busy, setBusy] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch("/api/admin/managed-orders", { cache: "no-store", signal });
      const body = await response.json() as { orders?: Order[]; error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not load managed orders.");
      setOrders(body.orders ?? []);
      setError("");
    } catch (reason) {
      if (signal?.aborted) return;
      setError(reason instanceof Error ? reason.message : "Could not load managed orders.");
    } finally {
      setLoading(false);
    }
  }, []);

  usePolling(reload, 30_000);

  async function act(order: Order, action: Action, pin?: string, prepMinutes?: number) {
    setBusy((current) => ({ ...current, [order.id]: action }));
    setError("");
    try {
      const response = await fetch("/api/admin/managed-orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: order.id, action, ...(pin ? { pin } : {}), ...(prepMinutes !== undefined ? { prepMinutes } : {}) }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not update order.");
      await reload();
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "Could not update order.";
      await reload();
      setError(message);
    } finally {
      setBusy((current) => {
        const next = { ...current };
        delete next[order.id];
        return next;
      });
    }
  }

  async function accept(order: Order) {
    let prepMinutes: number | undefined;
    if (!order.is_immediate) {
      const value = window.prompt("Preparation time in minutes", String(order.prep_minutes ?? order.default_prep_minutes));
      if (value === null) return;
      prepMinutes = Number(value);
      if (!Number.isInteger(prepMinutes) || prepMinutes < 0 || prepMinutes > 240) {
        setError("Enter a preparation time from 0 to 240 minutes.");
        return;
      }
    }
    await act(order, "accept", undefined, prepMinutes);
  }

  async function confirmPayment(order: Order, outcome: "paid" | "partially_paid" | "not_collected") {
    if (busy[order.id]) return;
    const method = window.prompt("Payment method received: cash or card");
    if (outcome !== "not_collected" && method !== "cash" && method !== "card") return;
    const amountText = outcome === "not_collected" ? "0" : window.prompt("Amount received (R)");
    if (amountText === null) return;
    const amountReceived = Math.round(Number(amountText) * 100);
    if (outcome !== "not_collected" && (!Number.isFinite(amountReceived) || amountReceived <= 0)) return;
    const changeText = method === "cash" && outcome !== "not_collected" ? window.prompt("Change given (R), or 0") : "0";
    if (changeText === null) return;
    const changeGiven = Math.round(Number(changeText) * 100);
    if (!Number.isFinite(changeGiven) || changeGiven < 0) return;
    const note = window.prompt(outcome === "not_collected" ? "Reason payment was not collected" : outcome === "partially_paid" ? "Reason for the short payment" : "Payment note (optional)")?.trim() ?? "";
    if ((outcome === "not_collected" || outcome === "partially_paid") && note.length < 3) return;
    const receiptReference = method === "card" ? window.prompt("Terminal receipt/reference (optional)")?.trim() || undefined : undefined;
    setBusy((current) => ({ ...current, [order.id]: "payment" }));
    setError("");
    try {
      const response = await fetch(`/api/orders/${order.id}/payment`, {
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
      setBusy((current) => {
        const next = { ...current };
        delete next[order.id];
        return next;
      });
    }
  }

  const visibleOrders = useMemo(() => {
    const allowed = tabs.find((candidate) => candidate[0] === tab)![2] as readonly string[];
    const filtered = orders.filter((order) => allowed.includes(order.status));
    return tab === "completed" ? filtered.filter((order) => isSameSouthAfricanDay(order.delivered_at)) : filtered;
  }, [orders, tab]);
  const groupedOrders = useMemo(() => {
    const groups = new Map<string, { name: string; orders: Order[] }>();
    for (const order of visibleOrders) {
      const group = groups.get(order.vendor_id) ?? { name: order.vendor?.business_name ?? "Shop unavailable", orders: [] };
      group.orders.push(order);
      groups.set(order.vendor_id, group);
    }
    return [...groups.entries()].sort((left, right) => left[1].name.localeCompare(right[1].name));
  }, [visibleOrders]);

  return <section>
    <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="Managed order status">
      {tabs.map(([key, label, statuses]) => {
        const statusList: readonly string[] = statuses;
        const count = key === "history" ? 0 : orders.filter((order) => statusList.includes(order.status)).length;
        return <button key={key} type="button" role="tab" aria-selected={tab === key} className={`btn ${tab === key ? "btn-primary" : "btn-secondary"}`} onClick={() => setTab(key)}>
          {label}{count > 0 ? ` (${count})` : ""}
        </button>;
      })}
    </div>
    {error && <p role="alert" className="mb-4 rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]">{error}</p>}
    {loading ? <div className="card p-5"><Loader size={48} label="Loading managed orders…" className="fm-loader--block" /></div>
      : groupedOrders.length === 0 ? <p className="card p-5 text-[var(--text-2)]">No orders in this view.</p>
        : <div className="space-y-6">{groupedOrders.map(([vendorId, group]) => <section key={vendorId} aria-label={`${group.name} orders`}>
          <h2 className="mb-2 text-xl font-black">{group.name} <span className="text-sm font-normal text-[var(--text-2)]">({group.orders.length})</span></h2>
          <div className="space-y-3">{group.orders.map((order) => {
            const manualPayment = ["cash_delivery", "card_delivery", "cash_collection", "card_collection"].includes(order.payment_option ?? "");
            const paymentStatus = manualPayment ? order.payment_status : order.checkout?.payment_status;
            const readyLongEnough = Boolean(order.ready_at && Date.now() - new Date(order.ready_at).getTime() >= 45 * 60_000);
            return <article key={order.id} className="card grid gap-3 p-4 lg:grid-cols-[1fr_auto]">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-extrabold">Order #{formatOrderNumber(order)}</h3>
                  <span className="rounded-full bg-[var(--bg)] px-3 py-1 text-xs font-bold">{statusLabel[order.status] ?? order.status.replaceAll("_", " ")}</span>
                  <span className="rounded-full bg-[var(--bg)] px-3 py-1 text-xs capitalize">{order.fulfilment}</span>
                </div>
                <p className="mt-1 text-sm text-[var(--text-2)]">
                  {order.checkout?.contact_name || order.customer?.full_name || "Customer"}
                  {(order.checkout?.contact_phone_e164 || order.customer?.phone_e164) ? ` · ${order.checkout?.contact_phone_e164 || order.customer?.phone_e164}` : ""}
                  {" · "}{new Date(order.created_at).toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg" })}
                </p>
                <p className="mt-1 text-xs capitalize text-[var(--muted)]">{manualPayment ? "Payment at handoff" : "Online payment"} · {paymentStatus ?? "payment status unavailable"}</p>
                {order.driver && <p className="mt-1 text-sm text-[var(--text-2)]">Driver: {order.driver.display_name || order.driver.full_name || "Assigned"}{order.driver.phone_e164 ? ` · ${order.driver.phone_e164}` : ""}</p>}
                {order.fulfilment === "delivery" && order.dropoff && <p className="mt-2 text-sm">
                  <strong>Delivery:</strong> {order.dropoff.delivery_landmark || "Customer pin"}{order.dropoff.delivery_note ? ` · ${order.dropoff.delivery_note}` : ""}
                  {" · "}<a className="font-bold text-[var(--primary-700)] underline" href={googleMapsNavigationUrl(order.dropoff.lat, order.dropoff.lng)} target="_blank" rel="noreferrer">Navigate</a>
                </p>}
                <ul className="mt-3 space-y-1 border-t border-[var(--border)] pt-3 text-sm">
                  {order.order_items.map((item, index) => {
                    const options = optionSummary(item.options_snapshot ?? []);
                    return <li key={`${order.id}-${index}`} className="flex justify-between gap-3">
                      <span>{item.quantity}× {displayProductName(item.name_snapshot)}{options && <small className="block text-xs text-[var(--text-2)]">{options}</small>}</span>
                      <span className="shrink-0">{zar(item.line_total_cents)}</span>
                    </li>;
                  })}
                </ul>
                {order.status === "ready" && order.handoverPin && <p className="mt-3 rounded-lg bg-[var(--primary-50)] p-3 text-sm font-bold">
                  {order.fulfilment === "delivery" ? "Driver pickup code" : "Customer collection code"}: {order.handoverPin.slice(0, 3)} {order.handoverPin.slice(3)}
                </p>}
                {order.ready_eta && order.status === "preparing" && <p className="mt-2 text-xs text-[var(--text-2)]">Estimated ready {new Date(order.ready_eta).toLocaleTimeString("en-ZA", { timeZone: "Africa/Johannesburg" })}</p>}
              </div>
              <div className="flex min-w-[180px] flex-col gap-2 lg:items-end">
                <p className="text-xl font-black">{zar(order.total_cents)}</p>
                {(order.status === "confirmed" || order.status === "awaiting_vendor") && <div className="flex gap-2">
                  <button className="btn btn-secondary" type="button" disabled={Boolean(busy[order.id])} onClick={() => void act(order, "decline")}>{busy[order.id] === "decline" ? "Declining…" : "Decline"}</button>
                  <button className="btn btn-primary" type="button" disabled={Boolean(busy[order.id])} onClick={() => void accept(order)}>{busy[order.id] === "accept" ? "Accepting…" : `Accept · ${order.is_immediate ? "Ready now" : `${order.prep_minutes ?? order.default_prep_minutes} min`}`}</button>
                </div>}
                {order.status === "preparing" && <button className="btn btn-primary" type="button" disabled={Boolean(busy[order.id])} onClick={() => void act(order, "ready")}>{busy[order.id] === "ready" ? "Updating…" : "Mark as ready"}</button>}
                {order.status === "ready" && order.fulfilment === "collection" && <>
                  {manualPayment && paymentStatus !== "paid" && <>
                    <button className="btn btn-primary" type="button" disabled={Boolean(busy[order.id])} onClick={() => void confirmPayment(order, "paid")}>Confirm payment</button>
                    <button className="btn btn-secondary" type="button" disabled={Boolean(busy[order.id])} onClick={() => void confirmPayment(order, "not_collected")}>Payment not collected</button>
                  </>}
                  <button className="btn btn-primary" type="button" disabled={Boolean(busy[order.id])} onClick={() => {
                    const pin = window.prompt("Optional: enter the customer's code.");
                    if (pin !== null) void act(order, "collected", pin.trim() || undefined);
                  }}>{busy[order.id] === "collected" ? "Confirming handover…" : "Handed to customer"}</button>
                  {readyLongEnough && <button className="btn btn-secondary" type="button" disabled={Boolean(busy[order.id])} onClick={() => {
                    if (window.confirm("Mark as not collected?")) void act(order, "no_show");
                  }}>{busy[order.id] === "no_show" ? "Updating…" : "No-show"}</button>}
                </>}
              </div>
            </article>;
          })}</div>
        </section>)}</div>}
    {!loading && orders.some((order) => activeStatuses.includes(order.status)) && <p className="mt-4 text-xs text-[var(--text-2)]">This view refreshes automatically. Enable push notifications in Admin → Account to receive managed-order alerts.</p>}
    {!loading && orders.some((order) => historyStatuses.includes(order.status)) && tab === "history" && <p className="mt-4 text-xs text-[var(--text-2)]">Showing up to 1,000 most recent managed orders.</p>}
  </section>;
}
