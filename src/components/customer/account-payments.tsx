"use client";

import { useEffect, useState } from "react";
import { ensureCustomerSession } from "@/lib/customer-session";
import { Loader } from "@/components/ui/loader";
import { CustomerHeader } from "./customer-header";
import { AccountBack, Icon, NavRow, Sheet } from "./account-ui";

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

  return <div className="customer-app ar">
    <CustomerHeader />
    <main className="ar-page">
      <AccountBack />
      <h1>Payment methods</h1>
      <p className="ar-sub">Choose how you pay at checkout.</p>

      <h2>Wallet</h2>
      <div className="ar-grp">
        <NavRow href="/account/wallet" icon="wallet" title="Fetcha wallet" sub="Check your balance and wallet activity" />
      </div>

      <h2>Cards</h2>
      <div className="ar-grp">
        {loading ? <div className="ar-empty"><Loader size={48} label="Loading saved cards…" className="fm-loader--block" /></div>
          : methods.length === 0
            ? <div className="ar-empty" style={{ padding: "26px 18px" }}>
              <div className="ar-ic"><Icon name="card" size={24} /></div>
              <b>No saved cards</b>Save a card after a successful online payment, or add one now.
            </div>
            : methods.map((card) => <div className="ar-row" key={card.id}>
              <span className="ar-ic"><Icon name="card" size={19} /></span>
              <span className="ar-tx">
                <b>{card.nickname} ·••• {card.last4}</b>
                <small>{card.brand ?? "Card"} · {card.bank ?? "Paystack"}{card.exp_month && card.exp_year ? ` · Exp ${card.exp_month}/${card.exp_year}` : ""}</small>
              </span>
              {card.is_default
                ? <span className="ar-pill">Default</span>
                : <button type="button" className="ar-btn soft sm" disabled={Boolean(busy)} onClick={() => void action("default", card.id)}>Make default</button>}
              <button type="button" className="ar-dots" aria-label={`Remove ${card.nickname}`} disabled={Boolean(busy)} style={{ color: "var(--a-red)" }} onClick={() => {
                if (window.confirm(`Remove ${card.nickname}?`)) void action("delete", card.id);
              }}><Icon name="trash" size={18} /></button>
            </div>)}
      </div>

      <button type="button" className="ar-btn full" style={{ marginTop: 12 }} onClick={() => setAddCardOpen(true)}><Icon name="plus" size={18} /> Add a card</button>
      <div className="ar-note"><Icon name="lock" size={18} /><span>Fetcha never stores your card number or CVV. Paystack keeps the reusable authorization for future payments.</span></div>
      {error && !addCardOpen && <p className="ar-msg err" role="alert">{error}</p>}
      {message && <p className="ar-msg ok" role="status">{message}</p>}
    </main>

    <Sheet open={addCardOpen} onClose={() => { if (busy !== "add") setAddCardOpen(false); }} label="Add a card">
      <h3>Add a card</h3>
      <div className="ar-note"><Icon name="shield" size={18} /><span>A R5.00 Paystack verification charge confirms the card and is automatically refunded. It is not an order.</span></div>
      {error && <p className="ar-msg err" role="alert">{error}</p>}
      <div className="ar-grp">
        <label className="ar-fld"><small>Email</small><input required type="email" maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" /></label>
        <label className="ar-fld"><small>Nickname (optional)</small><input maxLength={40} value={nickname} onChange={(event) => setNickname(event.target.value)} placeholder="e.g. My FNB card" /></label>
      </div>
      <button type="button" className="ar-btn full" style={{ marginTop: 16 }} disabled={Boolean(busy)} aria-busy={busy === "add"} onClick={() => void addCard()}>{busy === "add" ? "Opening Paystack…" : "Continue to Paystack"}</button>
    </Sheet>
  </div>;
}
