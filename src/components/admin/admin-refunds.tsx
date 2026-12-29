"use client";

import { useCallback, useEffect, useState } from "react";
import { zar } from "@/lib/money";
import { formatOrderNumber } from "@/lib/order-number";

type RefundMessage = { id: string; author_role: string; body: string; created_at: string; attachments: { id: string; file_name: string; url: string }[] };
type RefundNotification = { id: string; reply_allowed: boolean; closed_at: string | null; messages: RefundMessage[] };
type Refund = { id: string; order_id: string | null; merchant_subscription_id: string | null; customer_id: string | null; amount_cents: number; reason: string; provider_ref: string | null; status: string; method: string; created_at: string; notification: RefundNotification | null };
type Order = { id: string; number: number; service_number?: string | null; total_cents: number; fulfilment: string; customer: { full_name: string | null; phone_e164: string | null } | null; checkout_groups: { payment_method: string; payment_option: string; payment_status: string; provider_reference: string | null }[] };

export function AdminRefunds() {
  const [refunds, setRefunds] = useState<Refund[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [selected, setSelected] = useState("");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    const response = await fetch("/api/admin/refunds", { cache: "no-store" });
    const body = await response.json() as { refunds?: Refund[]; eligibleOrders?: Order[]; error?: string };
    if (!response.ok) throw new Error(body.error ?? "Could not load refunds.");
    setRefunds(body.refunds ?? []);
    setOrders(body.eligibleOrders ?? []);
  }, []);

  useEffect(() => { void load().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load refunds.")); }, [load]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const order = orders.find((candidate) => candidate.id === selected);
    const amountCents = Math.round(Number(amount) * 100);
    if (!order || !Number.isFinite(amountCents) || amountCents <= 0 || amountCents > order.total_cents || reason.trim().length < 3) {
      setError("Choose an order, enter a valid amount, and give a reason.");
      return;
    }

    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/refunds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: order.id, amountCents, reason: reason.trim() }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not initiate refund.");
      setMessage("Refund initiated.");
      setAmount("");
      setReason("");
      await load();
    } catch (reasonError) {
      setError(reasonError instanceof Error ? reasonError.message : "Could not initiate refund.");
    } finally {
      setBusy(false);
    }
  }

  async function messageCustomer(refund: Refund) {
    const body = window.prompt("Message to customer");
    if (!body?.trim()) return;
    const replyAllowed = window.confirm("Allow the customer to reply?");
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refundId: refund.id, body: body.trim(), replyAllowed }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not send message.");
      setMessage("Customer message sent.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not send message.");
    } finally {
      setBusy(false);
    }

  }

  async function manageThread(refund: Refund, action: "reply_allowed" | "close") {
    if (!refund.notification) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/messages/${refund.notification.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action === "reply_allowed"
          ? { action, replyAllowed: !refund.notification.reply_allowed }
          : { action }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not update the message thread.");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update the message thread.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="space-y-5">
    <form className="card grid gap-4 p-5" onSubmit={submit}>
      <h2 className="text-lg font-black">Initiate refund</h2>
      <label className="grid gap-1 text-sm font-bold">Order<select className="field" value={selected} onChange={(event) => { setSelected(event.target.value); const order = orders.find((candidate) => candidate.id === event.target.value); setAmount(order ? (order.total_cents / 100).toFixed(2) : ""); }}>
        <option value="">Choose a paid order</option>
        {orders.map((order) => <option key={order.id} value={order.id}>#{formatOrderNumber(order)} · {order.customer?.full_name ?? "Customer"} · {zar(order.total_cents)}</option>)}
      </select></label>
      <label className="grid gap-1 text-sm font-bold">Amount (R)<input className="field" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} /></label>
      <label className="grid gap-1 text-sm font-bold">Reason<textarea className="field min-h-24" value={reason} onChange={(event) => setReason(event.target.value)} /></label>
      <button className="btn btn-primary" disabled={busy}>{busy ? "Processing…" : "Initiate refund"}</button>
    </form>
    {error && <p role="alert" className="rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]">{error}</p>}
    {message && <p role="status" className="rounded-xl bg-[var(--success-bg)] p-3 text-sm">{message}</p>}
    <div className="space-y-3">{refunds.map((refund) => <article className="card p-4" key={refund.id}>
      <div className="flex items-start justify-between gap-4"><div><b>{refund.order_id ? `Order ${refund.order_id.slice(0, 8)}` : refund.merchant_subscription_id ? "Vendor subscription" : "Refund"}</b><p className="mt-1 text-sm text-[var(--text-2)]">{refund.reason}</p></div><strong>{zar(refund.amount_cents)}</strong></div>
      <p className="mt-2 text-xs capitalize text-[var(--text-2)]">{refund.status} · {refund.method}{refund.provider_ref ? ` · ${refund.provider_ref}` : ""}</p>
      {refund.order_id && <button type="button" className="mt-3 text-sm font-bold underline" disabled={busy} onClick={() => void messageCustomer(refund)}>Message customer</button>}
      {refund.notification && <div className="mt-4 border-t border-[var(--border)] pt-4">
        <div className="mb-2 flex flex-wrap gap-3 text-xs font-bold">
          <button type="button" onClick={() => void manageThread(refund, "reply_allowed")}>{refund.notification.reply_allowed ? "Disable replies" : "Allow replies"}</button>
          {!refund.notification.closed_at && <button type="button" onClick={() => void manageThread(refund, "close")}>Close thread</button>}
        </div>
        <div className="space-y-2">{refund.notification.messages.map((message) => <div className="rounded-lg bg-[var(--bg)] p-3 text-sm" key={message.id}>
          <b>{message.author_role === "admin" ? "Admin" : message.author_role === "customer" ? "Customer" : "System"}</b>
          <p>{message.body}</p>
          {message.attachments.map((attachment) => <a className="block text-xs font-bold underline" href={attachment.url} target="_blank" rel="noreferrer" key={attachment.id}>{attachment.file_name}</a>)}
        </div>)}</div>
      </div>}
    </article>)}</div>
  </section>;
}
