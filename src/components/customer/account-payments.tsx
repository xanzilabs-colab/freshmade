"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ensureCustomerSession } from "@/lib/customer-session";
import { Loader } from "@/components/ui/loader";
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
  const [addCardOpen, setAddCardOpen] = useState(false);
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
    <main className="cm-page cm-settings-page cm-payment-methods-page">
      <CustomerPageBack href="/account" label="Account" />
      <div className="cm-page-heading"><h1>Payment methods</h1><p>Choose how you pay at checkout.</p></div>
      <h2 className="cm-account-section-title">Wallet</h2>
      <Link className="cm-payment-wallet-link" href="/account/wallet">
        <span className="cm-payment-wallet-icon"><PaymentWalletIcon /></span>
        <span><strong>Fetcha wallet</strong><small>Check your balance and wallet activity</small></span>
        <span className="cm-payment-chevron" aria-hidden="true">›</span>
      </Link>
      <h2 className="cm-account-section-title">Cards</h2>
      {loading ? <div className="cm-settings-card"><Loader size={48} label="Loading saved cards…" className="fm-loader--block" /></div> : methods.length === 0
        ? <section className="cm-settings-card cm-payment-empty"><span className="cm-payment-empty-icon"><PaymentCardIcon /></span><strong>No saved cards</strong><p>Save a card after a successful online payment, or add one now.</p></section>
        : <section className="cm-payment-list">{methods.map((card) => <article className="cm-payment-card" key={card.id}>
          <span className="cm-payment-card-icon"><PaymentCardIcon /></span>
          <div className="cm-payment-card-copy"><strong>{card.nickname} ·••• {card.last4}</strong><small>{card.brand ?? "Card"} · {card.bank ?? "Paystack"}{card.exp_month && card.exp_year ? ` · Exp ${card.exp_month}/${card.exp_year}` : ""}</small></div>
          <div className="cm-payment-actions">
            {card.is_default ? <span className="cm-payment-default">Default</span> : <button type="button" disabled={Boolean(busy)} onClick={() => void action("default", card.id)}>Make default</button>}
            <button type="button" className="is-danger" aria-label={`Remove ${card.nickname}`} disabled={Boolean(busy)} onClick={() => {
              if (window.confirm(`Remove ${card.nickname}?`)) void action("delete", card.id);
            }}><PaymentTrashIcon /></button>
          </div>
        </article>)}</section>}
      <button type="button" className="cm-button w-full cm-payment-add-button" onClick={() => setAddCardOpen(true)}>Add a card</button>
      <p className="cm-payment-security-note"><PaymentLockIcon />Fetcha never stores your card number or CVV. Paystack keeps the reusable authorization for future payments.</p>
      {error && <p className="cm-form-error" role="alert">{error}</p>}
      {message && <p className="cm-form-success" role="status">{message}</p>}
    </main>
    {addCardOpen && <div className="cm-address-modal cm-payment-add-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setAddCardOpen(false); }}>
      <section className="cm-address-options-sheet cm-payment-add-sheet" role="dialog" aria-modal="true" aria-labelledby="cm-add-card-title">
        <div className="cm-modal-grab" />
        <h2 id="cm-add-card-title">Add a card</h2>
        <p className="cm-payment-add-note"><PaymentLockIcon />A R5.00 Paystack verification charge confirms the card and is automatically refunded. It is not an order.</p>
        <div className="cm-payment-add-fields">
          <label className="cm-form-field">Email<input required type="email" maxLength={254} className="cm-input" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" /></label>
          <label className="cm-form-field">Nickname (optional)<input className="cm-input" maxLength={40} value={nickname} onChange={(event) => setNickname(event.target.value)} placeholder="e.g. My FNB card" /></label>
        </div>
        <button type="button" className="cm-button w-full" disabled={Boolean(busy)} aria-busy={busy === "add"} onClick={() => void addCard()}>{busy === "add" ? "Opening Paystack…" : "Continue to Paystack"}</button>
      </section>
    </div>}
  </div>;
}

function PaymentWalletIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="18" height="15" rx="3" /><path d="M3 9V6a3 3 0 0 1 3-3h12M16 14h5" /><circle cx="16" cy="14" r=".7" /></svg>;
}

function PaymentCardIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="5" width="19" height="14" rx="3" /><path d="M2.5 10h19M6.5 15h4" /></svg>;
}

function PaymentTrashIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" /></svg>;
}

function PaymentLockIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>;
}
