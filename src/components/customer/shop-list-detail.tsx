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
  wallet_balance_cents: number;
  shop_runs: { id: string; status: string; driver_id: string | null; claim_expires_at: string | null }[];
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
  const [paymentOption, setPaymentOption] = useState<"wallet" | "card" | "pay_online">("wallet");
  const [busy, setBusy] = useState(false);
  const idempotencyKey = useRef<string | null>(null);

  const load = useCallback(async () => {
    const response = await fetch(`/api/shop-lists/${listId}`, { cache: "no-store" });
    const body = await response.json() as { list?: List; error?: string };
    if (!response.ok || !body.list) throw new Error(body.error ?? "Could not load this Shop List.");
    const loadedList = body.list;
    setList(loadedList);
    setPaymentOption((current) => current === "wallet" && loadedList.wallet_balance_cents < loadedList.total_cents ? "card" : current);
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

  async function submitRequest() {
    setBusy(true);
    setError("");
    idempotencyKey.current ??= crypto.randomUUID();
    try {
      const response = await fetch(`/api/shop-lists/${listId}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idempotencyKey: idempotencyKey.current }),
      });
      const body = await response.json() as { error?: string; status?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not submit your request.");
      setNotice("Request submitted. We’ll notify you when a shopper accepts it.");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not submit your request.");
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
        body: JSON.stringify({ paymentOption, idempotencyKey: idempotencyKey.current }),
      });
      shouldResetKey = !response.ok;
      const body = await response.json() as { error?: string; redirectUrl?: string; status?: string; code?: string };
      if (body.code === "wallet_insufficient") setPaymentOption("card");
      if (!response.ok) throw new Error(body.error ?? "Could not start payment.");
      if (body.redirectUrl) {
        window.location.assign(body.redirectUrl);
        return;
      }
      setNotice(body.status === "paid" ? "Payment received. Your shopper can now start." : "Payment is processing. We’ll update your Shop List when it clears.");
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
  const claimExpiry = list?.shop_runs.find((run) => run.status === "claimed")?.claim_expires_at ?? null;
  const claimExpired = Boolean(claimExpiry && Date.parse(claimExpiry) <= Date.now());
  const walletCanPay = Boolean(list && list.wallet_balance_cents >= list.total_cents);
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
            Waiting for a shopper to accept. You’ll be asked to pay before shopping starts.
          </p>}
          {list.status === "claimed" && list.payment_status !== "paid" && <p className="cm-account-subtitle" role="status">
            {claimExpired
              ? "The shopper’s payment window has ended. Your request will reopen for another shopper."
              : `A shopper accepted your request${claimExpiry ? ` · pay by ${new Date(claimExpiry).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : ""}. The shopper can start only after payment is confirmed.`}
          </p>}
          {list.status === "claimed" && list.payment_status === "paid" && <p className="cm-account-subtitle" role="status">
            Payment received. Your shopper can now start shopping.
          </p>}
          {list.status === "paid" && <p className="cm-account-subtitle" role="status">
            Payment received. Waiting for a shopper to accept your request.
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
          {(list.status === "draft" || (list.status === "claimed" && list.payment_status !== "paid" && !claimExpired)) && <>
            <section className="cm-shoplist-summary">
              <p>Matched items {zar(list.subtotal_cents)} · Holding amount {zar(list.holding_cents)} · Fees {zar(list.fee_cents)}</p>
              <strong>Total {zar(list.total_cents)}</strong>
              {list.status === "draft"
                ? <button type="button" className="cm-button cm-button--block" disabled={busy || list.shop_list_items.length === 0} onClick={() => void submitRequest()}>
                  {busy ? "Submitting…" : "Submit request"}
                </button>
                : <>
                  <label className="cm-shoplist-field">Payment method
                    <select value={paymentOption} onChange={(event) => setPaymentOption(event.target.value as typeof paymentOption)}>
                      <option value="wallet" disabled={!walletCanPay}>Fetcha wallet · {zar(list.wallet_balance_cents)} available</option>
                      <option value="card">Card</option>
                      <option value="pay_online">EFT</option>
                    </select>
                  </label>
                  {!walletCanPay && <p className="cm-account-subtitle" role="status">
                    Your wallet has {zar(list.wallet_balance_cents)}; this request costs {zar(list.total_cents)}. <Link href="/account/wallet">Add funds</Link> or choose another payment method.
                  </p>}
                  <button type="button" className="cm-button cm-button--block" disabled={busy} onClick={() => void payAfterClaim()}>
                    {busy ? "Preparing payment…" : "Pay and start shopping"}
                  </button>
                </>}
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
