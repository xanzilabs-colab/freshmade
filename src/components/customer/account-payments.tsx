"use client";

import { useEffect, useState } from "react";
import { ensureCustomerSession } from "@/lib/customer-session";
import { CustomerHeader, CustomerPageBack } from "./customer-header";

type PaymentMethod = {
  id: string;
  brand: string | null;
  last4: string;
  exp_month: string | null;
  exp_year: string | null;
  bank: string | null;
  nickname: string;
  is_default: boolean;
};

export function AccountPayments() {
  const [methods, setMethods] = useState<PaymentMethod[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [nickname, setNickname] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function load() {
    await ensureCustomerSession();
    const response = await fetch("/api/account/payments", { cache: "no-store" });
    const body = await response.json() as { paymentMethods?: PaymentMethod[]; error?: string };
    if (!response.ok) throw new Error(body.error ?? "Could not load saved cards.");
    setMethods(body.paymentMethods ?? []);
  }

  useEffect(() => {
    void load().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load saved cards.")).finally(() => setLoading(false));
  }, []);

  async function action(action: "default" | "delete", paymentMethodId: string) {
    setBusy(paymentMethodId);
    setError("");
    setMessage("");
    try {
      await ensureCustomerSession();
      const response = await fetch("/api/account/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, paymentMethodId }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not update this card.");
      setMessage(action === "delete" ? "Card removed." : "Default card updated.");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update this card.");
    } finally {
      setBusy("");
    }
  }

  async function addCard() {
    if (!email.trim()) {
      setError("Enter an email address for the R5.00 verification charge.");
      return;
    }
    setBusy("add");
    setError("");
    setMessage("");
    try {
      await ensureCustomerSession();
      const response = await fetch("/api/account/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "add", nickname: nickname.trim() || undefined, email: email.trim() }),
      });
      const body = await response.json() as { redirectUrl?: string; error?: string };
      if (!response.ok || !body.redirectUrl) throw new Error(body.error ?? "Could not start card verification.");
      window.location.assign(body.redirectUrl);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not start card verification.");
      setBusy("");
    }
  }

  return <div className="customer-app">
    <CustomerHeader />
    <main className="cm-page cm-settings-page">
      <CustomerPageBack href="/account" label="Account" />
      <div className="cm-page-heading"><p className="cm-eyebrow">PAYMENTS</p><h1>Saved cards</h1></div>
      <p className="cm-settings-note">FreshMade never stores your card number or CVV. Paystack stores the reusable authorization used for future payments.</p>
      {loading ? <p className="cm-settings-card">Loading saved cards…</p> : methods.length === 0
        ? <section className="cm-settings-card"><h2>No saved cards</h2><p>Save a card after a successful online payment, or verify a card below.</p></section>
        : <section className="cm-payment-list">{methods.map((card) => <article className="cm-payment-card" key={card.id}>
          <div><strong>{card.nickname} ·••• {card.last4}</strong><small>{card.brand ?? "Card"} · {card.bank ?? "Paystack"}{card.exp_month && card.exp_year ? ` · Exp ${card.exp_month}/${card.exp_year}` : ""}</small></div>
          <div className="cm-payment-actions">
            {!card.is_default && <button type="button" disabled={Boolean(busy)} onClick={() => void action("default", card.id)}>Make default</button>}
            {card.is_default && <span>Default card</span>}
            <button type="button" className="is-danger" disabled={Boolean(busy)} onClick={() => {
              if (window.confirm(`Remove ${card.nickname}?`)) void action("delete", card.id);
            }}>Remove</button>
          </div>
        </article>)}</section>}
      <section className="cm-settings-card cm-payment-add">
        <h2>Add a card</h2>
        <p>A R5.00 Paystack verification charge confirms the card and is automatically refunded. It is not an order.</p>
        <label className="cm-form-field">Email<input required type="email" maxLength={254} className="cm-input" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" /></label>
        <label className="cm-form-field">Nickname (optional)<input className="cm-input" maxLength={40} value={nickname} onChange={(event) => setNickname(event.target.value)} placeholder="e.g. My FNB card" /></label>
        <button type="button" className="cm-button w-full" disabled={Boolean(busy)} aria-busy={busy === "add"} onClick={() => void addCard()}>{busy === "add" ? "Opening Paystack…" : "Add card"}</button>
      </section>
      {error && <p className="cm-form-error" role="alert">{error}</p>}
      {message && <p className="cm-form-success" role="status">{message}</p>}
    </main>
  </div>;
}
