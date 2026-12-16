"use client";

import Link from "next/link";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { CustomerHeader, CustomerPageBack } from "./customer-header";
import { CopyIdButton } from "./copy-id-button";
import { Loader } from "@/components/ui/loader";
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
type WalletSheet = "deposit" | "transfer" | "pin" | null;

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
  const [walletSheet, setWalletSheet] = useState<WalletSheet>(null);
  const [transferReview, setTransferReview] = useState<{ walletId: string; amountCents: number } | null>(null);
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
    const params = new URLSearchParams(window.location.search);
    const requestedSheet = params.get("sheet");
    if (requestedSheet === "deposit" || requestedSheet === "transfer" || requestedSheet === "pin") setWalletSheet(requestedSheet);
    const depositState = params.get("deposit");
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
      setWalletSheet(null);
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

  function transfer(event: React.FormEvent) {
    event.preventDefault();
    const amountCents = walletAmountToCents(transferAmount);
    if (amountCents === null || amountCents < 100 || amountCents > 500_000) {
      setError("Enter a transfer from R1.00 to R5,000.00.");
      return;
    }
    if (!recipientWalletId.trim()) {
      setError("Enter the recipient’s Wallet ID.");
      return;
    }
    const walletId = recipientWalletId.trim().toUpperCase();
    if (!/^FW-[A-F0-9]{12}$/.test(walletId)) {
      setError("Enter a valid Wallet ID (FW- and 12 hexadecimal characters).");
      return;
    }
    if (walletId === wallet?.walletId) {
      setError("You cannot transfer money to your own wallet.");
      return;
    }
    if (amountCents > (wallet?.balanceCents ?? 0)) {
      setError("Your available wallet balance is too low for this transfer.");
      return;
    }
    setError("");
    setTransferReview({ walletId, amountCents });
  }

  async function confirmTransfer() {
    if (!transferReview) return;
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
          walletId: transferReview.walletId,
          amountCents: transferReview.amountCents,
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
      setTransferReview(null);
      setWalletSheet(null);
      setMessage(body.notificationQueued
        ? "Transfer complete. A WhatsApp notification has been queued for the recipient."
        : "Transfer complete.");
      try {
        await load();
      } catch {
        setError("Your transfer completed, but the wallet balance could not refresh. Reload this page to confirm the latest balance.");
      }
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
      <div className="cm-page-heading"><p className="cm-eyebrow">YOUR FETCHA BALANCE</p><h1>Fetcha wallet</h1></div>
      {error && <p className="cm-form-error" role="alert">{error}</p>}
      {message && <p className="cm-form-success" role="status">{message}</p>}
      {!savedAccount && !loading && <section className="cm-wallet-notice">
        <strong>Save your account to use wallet funds</strong>
        <p>Deposits and transfers are available after you sign in or link an account.</p>
        <Link href="/account/sign-in?preserve=guest">Save my account</Link>
      </section>}
      <section className="cm-wallet-balance">
        <span>Available balance</span>
        <strong>{loading ? <Loader size={32} label="Loading wallet balance…" /> : wallet ? zar(wallet.balanceCents) : "Unavailable"}</strong>
        {wallet && <div className="cm-wallet-ids">
          <span><small>Wallet ID</small><b>{wallet.walletId}</b><CopyIdButton value={wallet.walletId} label="Copy wallet ID" /></span>
          <span><small>Fetcha ID</small><b>{fetchaId}</b><CopyIdButton value={fetchaId} /></span>
        </div>}
      </section>
      {paymentMode === "mock" && <p className="cm-wallet-demo-notice" role="note">Demo wallet mode: deposits and any spending funded by them are simulated and clearly marked. They are not real money.</p>}
      {paymentMode === "paystack_test" && <p className="cm-wallet-demo-notice" role="note">Paystack test mode is active. Test deposits and spending are marked as demo and are not real money.</p>}
      {pinFeedback && <p className="cm-wallet-pin-feedback" role="status">{pinFeedback}</p>}

      <div className="cm-wallet-quick-actions" role="group" aria-label="Wallet actions">
        <button type="button" onClick={() => setWalletSheet("deposit")}><span aria-hidden>＋</span>Add money</button>
        <button type="button" onClick={() => { setTransferReview(null); setWalletSheet("transfer"); }}><span aria-hidden>↑</span>Send</button>
        <button type="button" onClick={() => setWalletSheet("pin")}><span aria-hidden>⌑</span>{wallet?.hasPin ? "PIN set" : "Set PIN"}</button>
      </div>
      <section className="cm-wallet-stats" aria-label="Wallet totals">
        <div><small>Added</small><strong>{zar(addedCents)}</strong></div>
        <div><small>Spent</small><strong>{zar(spentCents)}</strong></div>
      </section>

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
        {loading ? <Loader size={32} label="Loading transactions…" className="fm-loader--block" />
          : visibleTransactions.length === 0 ? <p className="cm-wallet-hint">{transactions.length === 0 ? "Deposits, order payments, transfers, refunds, and wallet credits will appear here." : `No ${transactionFilter === "added" ? "incoming" : "outgoing"} transactions yet.`}</p>
            : <div className="cm-wallet-transaction-list">{visibleTransactions.map((transaction, index) => {
              const incoming = incomingTypes.includes(transaction.type);
              const date = new Date(transaction.created_at);
              const dateLabel = new Intl.DateTimeFormat("en-ZA", { timeZone: "Africa/Johannesburg", dateStyle: "medium" }).format(date);
              const previous = visibleTransactions[index - 1];
              const previousDateLabel = previous
                ? new Intl.DateTimeFormat("en-ZA", { timeZone: "Africa/Johannesburg", dateStyle: "medium" }).format(new Date(previous.created_at))
                : null;
              return <Fragment key={transaction.id}>
                {dateLabel !== previousDateLabel && <h3 className="cm-wallet-day">{dateLabel}</h3>}
                <article className="cm-wallet-transaction">
                  <span className={`cm-wallet-transaction-icon ${incoming ? "is-incoming" : ""}`} aria-hidden>{incoming ? "+" : "−"}</span>
                  <span className="cm-wallet-transaction-copy"><strong>{transactionLabels[transaction.type]}</strong><small>{transaction.description}{transaction.related_wallet_id ? ` · ${transaction.related_wallet_id}` : ""} · {new Intl.DateTimeFormat("en-ZA", { timeZone: "Africa/Johannesburg", hour: "2-digit", minute: "2-digit" }).format(date)}</small></span>
                  <span className="cm-wallet-transaction-amount"><strong>{incoming ? "+" : "−"}{zar(transaction.amount_cents)}</strong>{(transaction.is_demo || transaction.provider === "mock") && <small className="cm-wallet-demo-tag">DEMO / MOCK</small>}</span>
                </article>
              </Fragment>;
            })}</div>}
      </section>
      <p className="cm-wallet-disclaimer">Wallet funds are for Fetcha purchases and transfers only. Transfers cannot be reversed once completed. Keep your wallet PIN private. Demo and test-mode balances are not real funds.</p>
    </main>
    {walletSheet && <div className="cm-wallet-sheet-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setWalletSheet(null); }}>
      <section className="cm-wallet-sheet" role="dialog" aria-modal="true" aria-labelledby="cm-wallet-sheet-title">
        <div className="cm-wallet-sheet-grab" />
        <div className="cm-wallet-sheet-heading">
          <div><h2 id="cm-wallet-sheet-title">{walletSheet === "deposit" ? "Add money" : walletSheet === "pin" ? (wallet?.hasPin ? "Change wallet PIN" : "Set wallet PIN") : transferReview ? "Review transfer" : "Transfer to a Fetcha wallet"}</h2>
            {walletSheet === "pin" && wallet && <span className={`cm-wallet-pin-badge ${wallet.hasPin ? "is-set" : ""}`}>{wallet.hasPin ? "PIN set" : "PIN not set"}</span>}
          </div>
          <button className="cm-wallet-sheet-close" type="button" aria-label="Close" disabled={busy} onClick={() => setWalletSheet(null)}>×</button>
        </div>
        {error && <p className="cm-form-error" role="alert">{error}</p>}
        {!savedAccount && !loading && <p className="cm-wallet-sheet-note">Save your account before using wallet funds. <Link href="/account/sign-in?preserve=guest">Save my account</Link></p>}
        {walletSheet === "deposit" && <form className="cm-wallet-sheet-content" onSubmit={(event) => void deposit(event)}>
          <p>Choose an amount and complete secure checkout. Wallet funds cannot be withdrawn to a bank account.</p>
          <div className="cm-wallet-amount-presets" aria-label="Suggested deposit amounts">{[50, 100, 200, 500].map((amount) =>
            <button type="button" key={amount} aria-pressed={depositAmount === String(amount) || depositAmount === `${amount}.00`} onClick={() => setDepositAmount(`${amount}.00`)}>R{amount}</button>,
          )}</div>
          <label className="cm-form-field">Deposit amount (R)
            <input className="cm-input" inputMode="decimal" value={depositAmount} onChange={(event) => setDepositAmount(event.target.value)} placeholder="50.00" disabled={busy || !savedAccount} />
          </label>
          {!paymentEmail && paymentMode !== "mock" && <label className="cm-form-field">Email for your payment receipt
            <input className="cm-input" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required disabled={busy || !savedAccount} />
          </label>}
          <small className="cm-wallet-hint">Deposits are R10.00–R50,000.00 per transaction. Paystack may charge payment processing fees.</small>
          <button className="cm-button" type="submit" disabled={busy || loading || !savedAccount}>{busy ? "Starting checkout…" : paymentMode === "mock" ? "Continue to demo payment" : "Continue to secure payment"}</button>
        </form>}
        {walletSheet === "pin" && <form className="cm-wallet-sheet-content" onSubmit={(event) => void savePin(event)}>
          <p>Use a private six-digit PIN to confirm every wallet transfer. Fetcha staff will never ask you for it.</p>
          {wallet?.hasPin && <label className="cm-form-field">Current PIN
            <input className="cm-input" type="password" inputMode="numeric" autoComplete="current-password" minLength={6} maxLength={6} pattern="[0-9]{6}" value={currentPin} onChange={(event) => setCurrentPin(event.target.value)} required disabled={busy || !savedAccount} />
          </label>}
          <label className="cm-form-field">New six-digit PIN
            <input className="cm-input" type="password" inputMode="numeric" autoComplete="new-password" minLength={6} maxLength={6} pattern="[0-9]{6}" value={newPin} onChange={(event) => setNewPin(event.target.value)} required disabled={busy || !savedAccount} />
          </label>
          <label className="cm-form-field">Confirm new PIN
            <input className="cm-input" type="password" inputMode="numeric" autoComplete="new-password" minLength={6} maxLength={6} pattern="[0-9]{6}" value={confirmPin} onChange={(event) => setConfirmPin(event.target.value)} required disabled={busy || !savedAccount} />
          </label>
          <button className="cm-button cm-button--secondary" type="submit" disabled={busy || loading || !savedAccount}>{busy ? "Saving PIN…" : wallet?.hasPin ? "Change PIN" : "Set PIN"}</button>
        </form>}
        {walletSheet === "transfer" && (transferReview
          ? <div className="cm-wallet-sheet-content">
            <div className="cm-wallet-review-row"><span>To</span><strong>{transferReview.walletId}</strong></div>
            <div className="cm-wallet-review-row"><span>Amount</span><strong>{zar(transferReview.amountCents)}</strong></div>
            <div className="cm-wallet-review-row"><span>Balance after</span><strong>{zar((wallet?.balanceCents ?? 0) - transferReview.amountCents)}</strong></div>
            <p className="cm-wallet-hint">Transfers cannot be reversed once completed. A WhatsApp notice will be sent to the recipient’s verified number.</p>
            <button className="cm-button" type="button" aria-busy={busy} disabled={busy || !savedAccount || !wallet?.hasPin} onClick={() => void confirmTransfer()}>{busy ? "Sending…" : `Confirm and send ${zar(transferReview.amountCents)}`}</button>
            <button className="cm-button cm-button--secondary" type="button" disabled={busy} onClick={() => setTransferReview(null)}>Edit transfer</button>
          </div>
          : <form className="cm-wallet-sheet-content" onSubmit={transfer}>
            <p>Transfers are final. Confirm the recipient’s Wallet ID carefully before sending.</p>
            {!wallet?.hasPin && <p className="cm-wallet-hint">Set your wallet PIN before sending a transfer.</p>}
            <label className="cm-form-field">Recipient Wallet ID
              <input className="cm-input" autoCapitalize="characters" autoComplete="off" value={recipientWalletId} onChange={(event) => { pendingTransferKey.current = null; setRecipientWalletId(event.target.value.toUpperCase()); }} placeholder="FW-XXXXXXXXXXXX" required disabled={busy || !savedAccount} />
            </label>
            <label className="cm-form-field">Amount (R)
              <input className="cm-input" inputMode="decimal" value={transferAmount} onChange={(event) => { pendingTransferKey.current = null; setTransferAmount(event.target.value); }} placeholder="25.00" required disabled={busy || !savedAccount} />
            </label>
            <label className="cm-form-field">Wallet PIN
              <input className="cm-input" type="password" inputMode="numeric" autoComplete="current-password" minLength={6} maxLength={6} pattern="[0-9]{6}" value={transferPin} onChange={(event) => { pendingTransferKey.current = null; setTransferPin(event.target.value); }} required disabled={busy || !savedAccount || !wallet?.hasPin} />
            </label>
            <small className="cm-wallet-hint">Transfers are R1.00–R5,000.00 each. A WhatsApp notice is sent to the recipient’s verified number.</small>
            <button className="cm-button cm-button--secondary" type="submit" disabled={busy || loading || !savedAccount || !wallet?.hasPin}>Review and send transfer</button>
          </form>)}
      </section>
    </div>}
  </div>;
}
