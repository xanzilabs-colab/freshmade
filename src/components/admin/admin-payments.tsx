"use client";

import { useEffect, useState } from "react";
import { zar } from "@/lib/money";

type QueueOrder = { id: string; number: number; total_cents: number; payshap_reference: string | null; payshap_expires_at: string | null; payshap_recipient_name: string | null; payshap_recipient_shap_id: string | null };
type QueueParcel = { id: string; service_number: string; fare_cents: number; payshap_reference: string | null; payshap_expires_at: string | null; payshap_recipient_name: string | null; payshap_recipient_shap_id: string | null };
type QueueShopList = { id: string; name: string; total_cents: number; payshap_reference: string | null; payshap_expires_at: string | null };
type UnsettledFee = { id: string; vendor_id: string; order_id: string; amount_cents: number; reason: string; created_at: string };

export function AdminPayments() {
  const [recipientName, setRecipientName] = useState("");
  const [shapId, setShapId] = useState("");
  const [onlyPayShap, setOnlyPayShap] = useState(false);
  const [orders, setOrders] = useState<QueueOrder[]>([]);
  const [parcels, setParcels] = useState<QueueParcel[]>([]);
  const [shopLists, setShopLists] = useState<QueueShopList[]>([]);
  const [unsettledFees, setUnsettledFees] = useState<UnsettledFee[]>([]);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState("");

  async function load() {
    const response = await fetch("/api/admin/payments", { cache: "no-store" });
    const body = await response.json() as {
      onlyPayShap?: boolean;
      setting?: { recipientName: string; shapId: string } | null;
      confirmationQueue?: QueueOrder[];
      parcelConfirmationQueue?: QueueParcel[];
      shopListConfirmationQueue?: QueueShopList[];
      unsettledFees?: UnsettledFee[];
      error?: string;
    };
    if (!response.ok) throw new Error(body.error ?? "Could not load payments.");
    setOnlyPayShap(body.onlyPayShap === true);
    setRecipientName(body.setting?.recipientName ?? "");
    setShapId(body.setting?.shapId ?? "");
    setOrders(body.confirmationQueue ?? []);
    setParcels(body.parcelConfirmationQueue ?? []);
    setShopLists(body.shopListConfirmationQueue ?? []);
    setUnsettledFees(body.unsettledFees ?? []);
  }

  useEffect(() => { void load().catch((reason) => setError(reason instanceof Error ? reason.message : "Could not load payments.")); }, []);

  async function save() {
    setBusy("save");
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "save_business", recipientName, shapId }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not save PayShap settings.");
      setMessage("Business PayShap details saved.");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save PayShap settings.");
    } finally {
      setBusy("");
    }
  }

  async function confirm(payload: { orderId?: string; parcelId?: string; shopListId?: string }) {
    setBusy(payload.orderId ?? payload.parcelId ?? payload.shopListId ?? "confirm");
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "confirm", ...payload }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not confirm payment.");
      setMessage("Payment confirmed.");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not confirm payment.");
    } finally {
      setBusy("");
    }
  }

  async function settleVendor(vendorId: string) {
      setBusy(vendorId);
      setError("");
      setMessage("");
      try {
        const response = await fetch("/api/admin/payments", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "settle_vendor_fees", vendorId }),
        });
        const body = await response.json() as { error?: string };
        if (!response.ok) throw new Error(body.error ?? "Could not settle fees.");
        setMessage("Vendor fee balance settled.");
        await load();
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "Could not settle fees.");
      } finally {
        setBusy("");
      }
  }

  return <div className="grid gap-5">
    <section className="card p-5">
      <h2 className="text-xl font-bold">Business PayShap</h2>
      {onlyPayShap && <p className="mt-2 rounded-xl bg-[var(--warning-bg)] p-3 text-sm">PayShap-only mode is active. Checkout will block until this ShapID is configured.</p>}
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-sm font-semibold">Recipient name<input className="field" value={recipientName} onChange={(event) => setRecipientName(event.target.value)} /></label>
        <label className="grid gap-1 text-sm font-semibold">Business ShapID<input className="field" value={shapId} onChange={(event) => setShapId(event.target.value)} /></label>
      </div>
      <button type="button" className="btn btn-primary mt-3" disabled={busy === "save" || !recipientName.trim() || !shapId.trim()} onClick={() => void save()}>{busy === "save" ? "Saving…" : "Save business PayShap"}</button>
    </section>

    {error && <p role="alert" className="rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]">{error}</p>}
    {message && <p role="status" className="rounded-xl bg-[var(--success-bg)] p-3 text-sm text-[var(--success)]">{message}</p>}

    <section className="card p-5">
      <h2 className="text-xl font-bold">Vendor fee balances</h2>
      <div className="mt-4 grid gap-3">
        {[...new Set(unsettledFees.map((fee) => fee.vendor_id))].map((vendorId) => {
          const total = unsettledFees.filter((fee) => fee.vendor_id === vendorId).reduce((sum, fee) => sum + fee.amount_cents, 0);
          return <article key={vendorId} className="rounded-xl border border-[var(--line)] p-4">
            <strong>{zar(total)} owed</strong>
            <p className="mt-1 text-xs text-[var(--text-2)]">Vendor ID: {vendorId}</p>
            <button type="button" className="btn btn-secondary mt-3" disabled={Boolean(busy)} onClick={() => void settleVendor(vendorId)}>Mark settled</button>
          </article>;
        })}
        {unsettledFees.length === 0 && <p className="text-sm text-[var(--text-2)]">No unpaid vendor fee balances.</p>}
      </div>
    </section>

    <section className="card p-5">
      <h2 className="text-xl font-bold">Payment confirmation queue</h2>
      <p className="mt-1 text-sm text-[var(--text-2)]">Check your banking app. Never accept screenshots.</p>
      <div className="mt-4 grid gap-3">
        {orders.map((order) => <article key={order.id} className="rounded-xl border border-[var(--line)] p-4">
          <strong>Order #{order.number}</strong>
          <p className="mt-1">Verify payment of {zar(order.total_cents)}, reference {order.payshap_reference}</p>
          <button type="button" className="btn btn-primary mt-3" disabled={Boolean(busy)} onClick={() => void confirm({ orderId: order.id })}>Payment confirmed</button>
        </article>)}
        {parcels.map((parcel) => <article key={parcel.id} className="rounded-xl border border-[var(--line)] p-4">
          <strong>Parcel {parcel.service_number}</strong>
          <p className="mt-1">Verify payment of {zar(parcel.fare_cents)}, reference {parcel.payshap_reference}</p>
          <button type="button" className="btn btn-primary mt-3" disabled={Boolean(busy)} onClick={() => void confirm({ parcelId: parcel.id })}>Payment confirmed</button>
        </article>)}
        {shopLists.map((list) => <article key={list.id} className="rounded-xl border border-[var(--line)] p-4">
          <strong>Shop List · {list.name}</strong>
          <p className="mt-1">Verify payment of {zar(list.total_cents)}, reference {list.payshap_reference}</p>
          <button type="button" className="btn btn-primary mt-3" disabled={Boolean(busy)} onClick={() => void confirm({ shopListId: list.id })}>Payment confirmed</button>
        </article>)}
        {!orders.length && !parcels.length && !shopLists.length && <p className="text-sm text-[var(--text-2)]">No PayShap payments are awaiting confirmation.</p>}
      </div>
    </section>
  </div>;
}
