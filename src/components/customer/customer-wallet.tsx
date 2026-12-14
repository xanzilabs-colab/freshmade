"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { CustomerHeader, CustomerPageBack } from "./customer-header";
import { CopyIdButton } from "./copy-id-button";
import { ensureCustomerSession } from "@/lib/customer-session";
import { zar } from "@/lib/money";
import { walletAmountToCents } from "@/lib/customer-wallet";

type WalletTransaction = {
  id: string;
  type: "deposit" | "spending" | "transfer_sent" | "transfer_received" | "refund" | "credit";
  status: "pending" | "completed" | "failed" | "refunded";
  amount_cents: number;
  balance_after_cents: number | null;
  provider: string;
  provider_reference: string | null;
  related_wallet_id: string | null;
  is_demo: boolean;
  description: string;
  created_at: string;
};

type WalletResponse = {
  wallet?: { walletId: string; balanceCents: number; hasPin: boolean };
  fetchaId?: string;
  savedAccount?: boolean;
  transactions?: WalletTransaction[];
  paymentEmail?: string | null;
  paymentMode?: string;
  error?: string;
};

type TransactionFilter = "all" | "added" | "spent";

const transactionLabels: Record<WalletTransaction["type"], string> = {
  deposit: "Deposit",
  spending: "Order payment",
  transfer_sent: "Transfer sent",
  transfer_received: "Transfer received",
  refund: "Refund",
  credit: "Wallet credit",
};

export function CustomerWallet() {
  const [wallet, setWallet] = useState<WalletResponse["wallet"]>();
  const [fetchaId, setFetchaId] = useState("");
  const [transactions, setTransactions] = useState<WalletTransaction[]>([]);
  const [transactionFilter, setTransactionFilter] = useState<TransactionFilter>("all");
  const [savedAccount, setSavedAccount] = useState(false);
  const [paymentEmail, setPaymentEmail] = useState("");
  const [paymentMode, setPaymentMode] = useState("paystack");
  const [depositAmount, setDepositAmount] = useState("50.00");
  const [email, setEmail] = useState("");
  const [recipientWalletId, setRecipientWalletId] = useState("");
  const [transferAmount, setTransferAmount] = useState("");
  const [transferPin, setTransferPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [currentPin, setCurrentPin] = useState("");
  const [pinFeedback, setPinFeedback] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const pendingTransferKey = useRef<string | null>(null);
  const incomingTypes: WalletTransaction["type"][] = ["deposit", "transfer_received", "refund", "credit"];
  const completedTransactions = transactions.filter((transaction) => transaction.status === "completed");
  const addedCents = completedTransactions
    .filter((transaction) => incomingTypes.includes(transaction.type))
    .reduce((total, transaction) => total + transaction.amount_cents, 0);
  const spentCents = completedTransactions
    .filter((transaction) => transaction.type === "spending" || transaction.type === "transfer_sent")
    .reduce((total, transaction) => total + transaction.amount_cents, 0);
  const visibleTransactions = transactions.filter((transaction) => {
    if (transactionFilter === "all") return true;
    const incoming = incomingTypes.includes(transaction.type);
    return transactionFilter === "added" ? incoming : !incoming;
  });

  const load = useCallback(async () => {
    const response = await fetch("/api/account/wallet", { cache: "no-store" });
    const body = await response.json() as WalletResponse;
    if (!response.ok || !body.wallet) throw new Error(body.error ?? "Could not load your Fetcha wallet.");
    setWallet(body.wallet);
    setFetchaId(body.fetchaId ?? "");
    setTransactions(body.transactions ?? []);
    setSavedAccount(Boolean(body.savedAccount));
    setPaymentEmail(body.paymentEmail ?? "");
    setPaymentMode(body.paymentMode ?? "paystack");
  }, []);

  useEffect(() => {
    let active = true;
    void ensureCustomerSession().then(load).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : "Could not load your Fetcha wallet.");
    }).finally(() => { if (active) setLoading(false); });
    const depositState = new URLSearchParams(window.location.search).get("deposit");
    if (depositState === "paid") setMessage("Your deposit was confirmed and added to your wallet.");
    else if (depositState === "cancelled") setMessage("Deposit checkout was cancelled; your wallet was not charged.");
    else if (depositState === "failed") setError("The deposit was not confirmed. No funds were added.");
    return () => { active = false; };
  }, [load]);

  async function deposit(event: React.FormEvent) {
    event.preventDefault();
    const amountCents = walletAmountToCents(depositAmount);
    if (amountCents === null || amountCents < 1000 || amountCents > 5_000_000) {
      setError("Enter a deposit from R10.00 to R50,000.00.");
      return;
    }
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await ensureCustomerSession();
      const response = await fetch("/api/account/wallet/deposit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amountCents, ...(email.trim() ? { email: email.trim() } : {}) }),
      });
      const body = await response.json() as { redirectUrl?: string; error?: string };
      if (!response.ok || !body.redirectUrl) throw new Error(body.error ?? "Could not start your wallet deposit.");
      window.location.assign(body.redirectUrl);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not start your wallet deposit.");
      setBusy(false);
    }
  }

  async function savePin(event: React.FormEvent) {
    event.preventDefault();
    if (newPin !== confirmPin) {
      setError("The new wallet PINs do not match.");
      return;
    }
    const changingExistingPin = Boolean(wallet?.hasPin);
    setBusy(true);
    setError("");
    setPinFeedback("");
    setMessage("");
    try {
      await ensureCustomerSession();
      const response = await fetch("/api/account/wallet/pin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin: newPin, ...(wallet?.hasPin ? { currentPin } : {}) }),
      });
      const body = await response.json() as { error?: string; saved?: boolean; message?: string };
      if (!response.ok || !body.saved) throw new Error(body.error ?? "Could not save your wallet PIN.");
      setNewPin("");
      setConfirmPin("");
      setCurrentPin("");
      setWallet((current) => current ? { ...current, hasPin: true } : current);
      setPinFeedback(body.message ?? `Your wallet PIN is ${changingExistingPin ? "changed" : "set"} and is required for transfers.`);
      try {
        await load();
      } catch {
        setError("Your PIN was saved, but we couldn't refresh your wallet status. Please reload the page to confirm.");
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save your wallet PIN.");
    } finally {
      setBusy(false);
    }
  }

  async function transfer(event: React.FormEvent) {
    event.preventDefault();
    const amountCents = walletAmountToCents(transferAmount);
    if (amountCents === null || amountCents < 100 || amountCents > 500_000) {
      setError("Enter a transfer from R1.00 to R5,000.00.");
      return;
    }
    pendingTransferKey.current ??= crypto.randomUUID();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await ensureCustomerSession();
      const response = await fetch("/api/account/wallet/transfer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          walletId: recipientWalletId,
          amountCents,
          pin: transferPin,
          idempotencyKey: pendingTransferKey.current,
        }),
      });
      const body = await response.json() as { error?: string; notificationQueued?: boolean };
      if (!response.ok) throw new Error(body.error ?? "Could not complete the wallet transfer.");
      pendingTransferKey.current = null;
      setTransferPin("");
      setRecipientWalletId("");
      setTransferAmount("");
      await load();
      setMessage(body.notificationQueued
        ? "Transfer complete. A WhatsApp notification has been queued for the recipient."
        : "Transfer complete.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not complete the wallet transfer.");
    } finally {
      setBusy(false);
    }
  }

  return <div className="customer-app cm-wallet-page">
    <CustomerHeader />
    <main className="cm-page cm-wallet-main">
      <CustomerPageBack />
      <div className="cm-page-heading"><p className="cm-eyebrow">YOUR FETCHA BALANCE</p><h1>Wallet</h1></div>
      {error && <p className="cm-form-error" role="alert">{error}</p>}
      {message && <p className="cm-form-success" role="status">{message}</p>}
      {!savedAccount && !loading && <section className="cm-wallet-notice">
        <strong>Save your account to use wallet funds</strong>
        <p>Deposits and transfers are available after you sign in or link an account.</p>
        <Link href="/account/sign-in?preserve=guest">Save my account</Link>
      </section>}
      <section className="cm-wallet-balance">
        <span>Available balance</span>
        <strong>{loading ? "Loading…" : wallet ? zar(wallet.balanceCents) : "Unavailable"}</strong>
        {wallet && <div className="cm-wallet-ids">
          <span><small>Wallet ID</small><b>{wallet.walletId}</b><CopyIdButton value={wallet.walletId} label="Copy wallet ID" /></span>
          <span><small>Fetcha ID</small><b>{fetchaId}</b><CopyIdButton value={fetchaId} /></span>
        </div>}
      </section>
      {paymentMode === "mock" && <p className="cm-wallet-demo-notice" role="note">Demo wallet mode: deposits and any spending funded by them are simulated and clearly marked. They are not real money.</p>}
      {paymentMode === "paystack_test" && <p className="cm-wallet-demo-notice" role="note">Paystack test mode is active. Test deposits and spending are marked as demo and are not real money.</p>}

      <div className="cm-wallet-quick-actions" role="group" aria-label="Wallet actions">
        <a href="#wallet-deposit"><span aria-hidden>＋</span>Add money</a>
        <a href="#wallet-transfer"><span aria-hidden>↑</span>Send</a>
        <a href="#wallet-pin"><span aria-hidden>⌑</span>PIN</a>
      </div>
      <section className="cm-wallet-stats" aria-label="Wallet totals">
        <div><small>Added</small><strong>{zar(addedCents)}</strong></div>
        <div><small>Spent</small><strong>{zar(spentCents)}</strong></div>
      </section>

      <div className="cm-wallet-actions">
        <section className="cm-wallet-card" id="wallet-deposit">
          <h2>Add money</h2>
          <p>Choose an amount and complete secure checkout. Wallet funds cannot be withdrawn to a bank account.</p>
          <form onSubmit={(event) => void deposit(event)}>
            <label className="cm-form-field">Deposit amount (R)
              <input className="cm-input" inputMode="decimal" value={depositAmount} onChange={(event) => setDepositAmount(event.target.value)} placeholder="50.00" disabled={busy || !savedAccount} />
            </label>
            {!paymentEmail && paymentMode !== "mock" && <label className="cm-form-field">Email for your payment receipt
              <input className="cm-input" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required disabled={busy || !savedAccount} />
            </label>}
            <small className="cm-wallet-hint">Deposits are R10.00–R50,000.00 per transaction. Paystack may charge payment processing fees.</small>
            <button className="cm-button" type="submit" disabled={busy || loading || !savedAccount}>{busy ? "Starting checkout…" : paymentMode === "mock" ? "Continue to demo payment" : "Continue to secure payment"}</button>
          </form>
        </section>

        <section className="cm-wallet-card" id="wallet-pin">
          <div className="cm-wallet-pin-heading">
            <h2>{wallet?.hasPin ? "Change wallet PIN" : "Set wallet PIN"}</h2>
            {wallet && <span className={`cm-wallet-pin-badge ${wallet.hasPin ? "is-set" : ""}`}>{wallet.hasPin ? "PIN set" : "PIN not set"}</span>}
          </div>
          {pinFeedback && <p className="cm-wallet-pin-feedback" role="status">{pinFeedback}</p>}
          <p>Use a private six-digit PIN to confirm every wallet transfer. Fetcha staff will never ask you for it.</p>
          <form onSubmit={(event) => void savePin(event)}>
            {wallet?.hasPin && <label className="cm-form-field">Current PIN
              <input className="cm-input" type="password" inputMode="numeric" autoComplete="current-password" minLength={6} maxLength={6} pattern="[0-9]{6}" value={currentPin} onChange={(event) => setCurrentPin(event.target.value)} required disabled={busy || !savedAccount} />
            </label>}
            <label className="cm-form-field">New six-digit PIN
              <input className="cm-input" type="password" inputMode="numeric" autoComplete="new-password" minLength={6} maxLength={6} pattern="[0-9]{6}" value={newPin} onChange={(event) => setNewPin(event.target.value)} required disabled={busy || !savedAccount} />
            </label>
            <label className="cm-form-field">Confirm new PIN
              <input className="cm-input" type="password" inputMode="numeric" autoComplete="new-password" minLength={6} maxLength={6} pattern="[0-9]{6}" value={confirmPin} onChange={(event) => setConfirmPin(event.target.value)} required disabled={busy || !savedAccount} />
            </label>
            <button className="cm-button cm-button--secondary" type="submit" disabled={busy || loading || !savedAccount}>{wallet?.hasPin ? "Change PIN" : "Set PIN"}</button>
          </form>
        </section>

        <section className="cm-wallet-card" id="wallet-transfer">
          <h2>Transfer to a Fetcha wallet</h2>
          <p>Transfers are final. Confirm the recipient’s Wallet ID carefully before sending.</p>
          {!wallet?.hasPin && <p className="cm-wallet-hint">Set your wallet PIN above before you send a transfer.</p>}
          <form onSubmit={(event) => void transfer(event)}>
            <label className="cm-form-field">Recipient Wallet ID
              <input className="cm-input" autoCapitalize="characters" autoComplete="off" value={recipientWalletId} onChange={(event) => setRecipientWalletId(event.target.value.toUpperCase())} placeholder="FW-XXXXXXXXXXXX" required disabled={busy || !savedAccount} />
            </label>
            <label className="cm-form-field">Amount (R)
              <input className="cm-input" inputMode="decimal" value={transferAmount} onChange={(event) => setTransferAmount(event.target.value)} placeholder="25.00" required disabled={busy || !savedAccount} />
            </label>
            <label className="cm-form-field">Wallet PIN
              <input className="cm-input" type="password" inputMode="numeric" autoComplete="current-password" minLength={6} maxLength={6} pattern="[0-9]{6}" value={transferPin} onChange={(event) => setTransferPin(event.target.value)} required disabled={busy || !savedAccount || !wallet?.hasPin} />
            </label>
            <small className="cm-wallet-hint">Transfers are R1.00–R5,000.00 each. A WhatsApp notice is sent to the recipient’s verified number.</small>
            <button className="cm-button" type="submit" disabled={busy || loading || !savedAccount || !wallet?.hasPin}>{busy ? "Sending…" : "Review and send transfer"}</button>
          </form>
        </section>
      </div>

      <section className="cm-wallet-history" id="history">
        <h2>Recent transactions</h2>
        <div className="cm-wallet-filters" role="group" aria-label="Filter transactions">
          {(["all", "added", "spent"] as const).map((filter) => <button
            type="button"
            key={filter}
            aria-pressed={transactionFilter === filter}
            onClick={() => setTransactionFilter(filter)}
          >{filter === "all" ? "All" : filter === "added" ? "Added" : "Spent"}</button>)}
        </div>
        {loading ? <p className="cm-wallet-hint">Loading transactions…</p>
          : visibleTransactions.length === 0 ? <p className="cm-wallet-hint">{transactions.length === 0 ? "Deposits, order payments, transfers, refunds, and wallet credits will appear here." : `No ${transactionFilter === "added" ? "incoming" : "outgoing"} transactions yet.`}</p>
            : <div className="cm-wallet-transaction-list">{visibleTransactions.map((transaction) => {
              const incoming = incomingTypes.includes(transaction.type);
              return <article className="cm-wallet-transaction" key={transaction.id}>
                <span className={`cm-wallet-transaction-icon ${incoming ? "is-incoming" : ""}`} aria-hidden>{incoming ? "+" : "−"}</span>
                <span className="cm-wallet-transaction-copy"><strong>{transactionLabels[transaction.type]}</strong><small>{transaction.description}{transaction.related_wallet_id ? ` · ${transaction.related_wallet_id}` : ""}</small><small>{new Intl.DateTimeFormat("en-ZA", { dateStyle: "medium", timeStyle: "short" }).format(new Date(transaction.created_at))} · {transaction.status}</small></span>
                <span className="cm-wallet-transaction-amount"><strong>{incoming ? "+" : "−"}{zar(transaction.amount_cents)}</strong>{(transaction.is_demo || transaction.provider === "mock") && <small className="cm-wallet-demo-tag">DEMO / MOCK</small>}</span>
              </article>;
            })}</div>}
      </section>
      <p className="cm-wallet-disclaimer">Wallet funds are for Fetcha purchases and transfers only. Transfers cannot be reversed once completed. Keep your wallet PIN private. Demo and test-mode balances are not real funds.</p>
    </main>
  </div>;
}
