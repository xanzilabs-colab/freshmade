"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { CustomerHeader } from "./customer-header";
import { ensureCustomerSession } from "@/lib/customer-session";
import { zar } from "@/lib/money";
import { Loader } from "@/components/ui/loader";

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
  holding_cents: number;
  subtotal_cents: number;
  fee_cents: number;
  total_cents: number;
  refunded_cents: number;
  delivery_address_text: string | null;
  payment_status: string;
  payment_option: string | null;
  cash_enabled: boolean;
  shop_list_groups: Group[];
  shop_list_items: Item[];
};

function statusCopy(status: string) {
  return status.replaceAll("_", " ");
}

export function ShopListDetail({ listId, initialWarning = "", paymentMessage = "" }: {
  listId: string;
  initialWarning?: string;
  paymentMessage?: string;
}) {
  const [list, setList] = useState<List | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(initialWarning || paymentMessage);
  const [paymentOption, setPaymentOption] = useState<"wallet" | "card" | "pay_online" | "cash_delivery">("wallet");
  const [busy, setBusy] = useState(false);
  const idempotencyKey = useRef<string | null>(null);

  const load = useCallback(async () => {
    const response = await fetch(`/api/shop-lists/${listId}`, { cache: "no-store" });
    const body = await response.json() as { list?: List; error?: string };
    if (!response.ok || !body.list) throw new Error(body.error ?? "Could not load this Shop List.");
    setList(body.list);
  }, [listId]);

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        await ensureCustomerSession();
        await load();
        if (active) setError("");
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : "Could not load this Shop List.");
      } finally {
        if (active) setLoading(false);
      }
    };
    void refresh();
    const interval = window.setInterval(() => { void refresh(); }, 10_000);
    return () => { active = false; window.clearInterval(interval); };
  }, [load]);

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

  async function continueToPayment() {
    setBusy(true);
    setError("");
    idempotencyKey.current ??= crypto.randomUUID();
    try {
      const response = await fetch(`/api/shop-lists/${listId}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paymentOption, idempotencyKey: idempotencyKey.current }),
      });
      const body = await response.json() as { error?: string; redirectUrl?: string; status?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not continue to payment.");
      if (body.redirectUrl) {
        window.location.assign(body.redirectUrl);
        return;
      }
      setNotice(body.status === "submitted" ? "Shop Run requested. Cash is due when your shopper delivers it." : "Payment received. Your Shop Run is ready.");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not continue to payment.");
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
  return <div className="customer-app cm-shoplist-app">
    <CustomerHeader />
    <main className="cm-page">
      <div className="cm-shoplist-page">
        <Link className="cm-page-back" href="/shop-lists"><span aria-hidden>{"<"}</span> Shop Lists</Link>
        {loading && <Loader size={48} label="Loading your Shop List…" className="fm-loader--block" />}
        {error && <p className="fm-snackbar fm-snackbar--error" role="alert">{error}</p>}
        {notice && <p className="fm-snackbar fm-snackbar--info" role="status">{notice}</p>}
        {list && <>
          <p className="cm-profile-eyebrow">{list.kind === "stokvel" ? "Stokvel list" : list.kind === "errands" ? "Errands" : "Shop List"}</p>
          <h1>{list.name}</h1>
          <p className="cm-account-subtitle">Status: <strong>{statusCopy(list.status)}</strong>{list.delivery_address_text ? ` · Deliver to ${list.delivery_address_text}` : ""}</p>
          {list.status === "submitted" && <p className="cm-account-subtitle">
            {list.payment_option === "cash_delivery"
              ? "Cash is due at delivery. This request is available to approved shoppers."
              : `Payment ${statusCopy(list.payment_status)}. It appears on the driver board after payment is confirmed.`}
          </p>}
          {list.status === "draft" && <div className="cm-shoplist-summary">
            <p>{list.shop_list_items.length} items · {list.budget_cents === null ? "No budget set" : `Budget ${zar(list.budget_cents)}`}</p>
          </div>}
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
                }}>Move section up</button>
                <button className="cm-button cm-button--secondary cm-button--small" type="button" disabled={groupIndex === groups.length - 1} onClick={() => {
                  const reordered = groups.slice();
                  [reordered[groupIndex + 1], reordered[groupIndex]] = [reordered[groupIndex], reordered[groupIndex + 1]];
                  void saveGroups(reordered);
                }}>Move section down</button>
              </div>}
            </div>
            {list.shop_list_items.filter((item) => item.group_id === group.id).map((item) => <article className="cm-shoplist-card-row" key={item.id}>
              {item.image_url ? <img src={item.image_url} alt="" width={56} height={56} className="cm-shoplist-product-image" referrerPolicy="no-referrer" /> : <span className="cm-cart-circle-icon" aria-hidden="true">□</span>}
              <span className="cm-shoplist-card-row-copy">
                <strong>{item.name}{item.is_priority ? " · Priority" : ""}</strong>
                <small>Requested × {item.quantity}{item.note ? ` · ${item.note}` : ""}</small>
                {item.shop_catalogue_products && <small>{item.shop_catalogue_products.brand ?? ""} {item.shop_catalogue_products.size_label ?? ""} · {zar(item.shop_catalogue_products.price_cents)}</small>}
                {!item.shop_catalogue_products && list.status === "draft" && <small>Not in catalogue · price confirmed from receipt</small>}
                {list.status !== "draft" && <small>Status: {statusCopy(item.status)}{item.found_qty !== null ? ` · found ${item.found_qty} of ${item.quantity}` : ""}</small>}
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
          {list.status === "draft" && <>
            <section className="cm-shoplist-summary">
              <label className="cm-shoplist-field">Payment
                <select value={paymentOption} onChange={(event) => setPaymentOption(event.target.value as typeof paymentOption)}>
                  <option value="wallet">Fetcha wallet</option>
                  <option value="card">Card / online</option>
                  <option value="pay_online">EFT</option>
                  {list.cash_enabled && <option value="cash_delivery">Cash on delivery</option>}
                </select>
              </label>
              <p>Matched items {zar(list.subtotal_cents)} · Holding amount {zar(list.holding_cents)} · Fees {zar(list.fee_cents)}</p>
              <strong>Total {zar(list.total_cents)}</strong>
              <button type="button" className="cm-button cm-button--block" disabled={busy || list.shop_list_items.length === 0} onClick={() => void continueToPayment()}>
                {busy ? "Preparing checkout…" : "Continue"}
              </button>
            </section>
          </>}
          {list.status !== "draft" && <section className="cm-shoplist-summary">
            <p>Items {zar(list.subtotal_cents)} · Fees {zar(list.fee_cents)}</p>
            <strong>Total {zar(list.total_cents)}</strong>
            {list.refunded_cents > 0 && <p>Wallet refunds {zar(list.refunded_cents)}</p>}
          </section>}
        </>}
      </div>
    </main>
  </div>;
}
