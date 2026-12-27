"use client";

import Link from "next/link";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import {
  cachedFetch,
  clearClientReadCache,
  peekCachedJson,
  refreshCachedFetch,
  subscribeClientReadCache,
  type CachePolicy,
} from "@/lib/client-read-cache";
import { CustomerHeader } from "./customer-header";
import { Loader } from "@/components/ui/loader";
import { ensureCustomerSession } from "@/lib/customer-session";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { zar } from "@/lib/money";
import { walletAmountToCents } from "@/lib/customer-wallet";
import { AccountBack, CopyBtn, Icon, Sheet, useToast } from "./account-ui";
import type { IconName } from "./account-ui";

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

const WALLET_CACHE_POLICY = {
  maxAgeMs: 15_000,
  staleWhileRevalidateMs: 7 * 24 * 60 * 60_000,
  cacheNoStore: true,
  persist: true,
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

const transactionIcons: Record<WalletTransaction["type"], IconName> = {
  deposit: "down",
  spending: "receipt",
  transfer_sent: "up",
  transfer_received: "down",
  refund: "refund",
  credit: "gift",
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
  const [cacheScope, setCacheScope] = useState<string | null>(null);
  const [guestSession, setGuestSession] = useState<boolean | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const pendingTransferKey = useRef<string | null>(null);
  const { show, toast } = useToast();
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

  const load = useCallback(async (scope: string, forceRefresh = false) => {
    await ensureCustomerSession();
    const { data, error: sessionError } = await supabaseBrowser().auth.getSession();
    if (sessionError) throw sessionError;
    if (data.session?.user.id !== scope) {
      clearClientReadCache({ preservePublic: true });
      throw new Error("Your customer account changed. Reopen your wallet to refresh its balance.");
    }
    const policy: CachePolicy = { ...WALLET_CACHE_POLICY, scope };
    const request = forceRefresh ? refreshCachedFetch : cachedFetch;
    const response = await request("/api/account/wallet", { cache: "no-store" }, policy);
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
    let scope: string | null = null;
    const applyCachedWallet = () => {
      if (!scope) return false;
      const policy: CachePolicy = { ...WALLET_CACHE_POLICY, scope };
      const body = peekCachedJson<WalletResponse>("/api/account/wallet", policy);
      if (!body?.wallet) return false;
      setWallet(body.wallet);
      setFetchaId(body.fetchaId ?? "");
      setTransactions(body.transactions ?? []);
      setSavedAccount(Boolean(body.savedAccount));
      setPaymentEmail(body.paymentEmail ?? "");
      setPaymentMode(body.paymentMode ?? "paystack");
      setLoading(false);
      return true;
    };
    const unsubscribe = subscribeClientReadCache((url, updatedScope) => {
      if (url === "/api/account/wallet" && updatedScope === scope) applyCachedWallet();
    });
    const initialize = async () => {
      await ensureCustomerSession();
      const { data, error: sessionError } = await supabaseBrowser().auth.getSession();
      if (sessionError) throw sessionError;
      if (!data.session) throw new Error("Your customer session is unavailable. Please sign in again.");
      scope = data.session.user.id;
      if (!active) return;
      setCacheScope(scope);
      setGuestSession(Boolean(data.session.user.is_anonymous));
      applyCachedWallet();
      await load(scope);
    };
    void initialize().catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : "Could not load your Fetcha wallet.");
    }).finally(() => { if (active) setLoading(false); });
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible" && scope) {
        void load(scope, true).catch((reason: unknown) => {
          if (active) setError(reason instanceof Error ? reason.message : "Could not refresh your wallet.");
        });
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    const params = new URLSearchParams(window.location.search);
    const requestedSheet = params.get("sheet");
    if (requestedSheet === "deposit" || requestedSheet === "transfer" || requestedSheet === "pin") setWalletSheet(requestedSheet);
    const depositState = params.get("deposit");
    if (depositState === "paid") setMessage("Your deposit was confirmed and added to your wallet.");
    else if (depositState === "cancelled") setMessage("Deposit checkout was cancelled; your wallet was not charged.");
    else if (depositState === "failed") setError("The deposit was not confirmed. No funds were added.");
    return () => {
      active = false;
      unsubscribe();
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [load]);

  function closeSheet() {
    if (busy) return;
    setWalletSheet(null);
    setTransferReview(null);
  }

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
        if (!cacheScope) throw new Error("The customer session is unavailable.");
        await load(cacheScope, true);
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
        if (!cacheScope) throw new Error("The customer session is unavailable.");
        await load(cacheScope, true);
      } catch {
        setError("Your transfer completed, but the wallet balance could not refresh. Reload this page to confirm the latest balance.");
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not complete the wallet transfer.");
    } finally {
      setBusy(false);
    }
  }

  const balanceNode = guestSession === true
    ? zar(0)
    : loading ? <Loader size={32} label="Loading wallet balance…" /> : wallet ? zar(wallet.balanceCents) : "Unavailable";
  const sheetError = error && walletSheet ? <p className="ar-msg err" role="alert">{error}</p> : null;
  const unsavedNote = !savedAccount && !loading
    ? <p className="ar-note warn">Save your account before using wallet funds. <Link href="/account/sign-in?preserve=guest">Save my account</Link></p>
    : null;
  const sheetTitle = walletSheet === "deposit" ? "Add money"
    : walletSheet === "pin" ? (wallet?.hasPin ? "Change wallet PIN" : "Set wallet PIN")
      : transferReview ? "Review transfer" : "Transfer to a Fetcha wallet";
  const depositNumber = Number.parseFloat(depositAmount);

  return <div className="customer-app ar">
    <CustomerHeader />
    <main className="ar-page">
      <AccountBack />
      <div className="ar-kicker">Your Fetcha balance</div>
      <h1>Fetcha wallet</h1>

      {error && !walletSheet && <p className="ar-msg err" role="alert">{error}</p>}
      {message && <p className="ar-msg ok" role="status">{message}</p>}
      {pinFeedback && <p className="ar-msg ok" role="status">{pinFeedback}</p>}
      {!walletSheet && unsavedNote}

      <div className="ar-dk">
        <small>Available balance</small>
        <div className="ar-bal">{balanceNode}</div>
        {wallet && <>
          <div className="ar-idr"><span>Wallet ID</span><b>{wallet.walletId}</b><CopyBtn variant="dark" value={wallet.walletId} label="Copy Wallet ID" onCopied={show} /></div>
          <div className="ar-idr"><span>Fetcha ID</span><b>{fetchaId}</b><CopyBtn variant="dark" value={fetchaId} label="Copy Fetcha ID" onCopied={show} /></div>
        </>}
      </div>

      {paymentMode === "mock" && <p className="ar-amb" role="note">Demo wallet mode: deposits and any spending funded by them are simulated and clearly marked. They are not real money.</p>}
      {paymentMode === "paystack_test" && <p className="ar-amb" role="note">Paystack test mode is active. Test deposits and spending are marked as demo and are not real money.</p>}

      <div className="ar-acts3" role="group" aria-label="Wallet actions">
        <button type="button" className="ar-btn" onClick={() => setWalletSheet("deposit")}><Icon name="plus" size={17} /> Add money</button>
        <button type="button" className="ar-btn soft" onClick={() => { setTransferReview(null); setWalletSheet("transfer"); }}><Icon name="up" size={17} /> Send</button>
        <button type="button" className="ar-btn soft" onClick={() => setWalletSheet("pin")}><Icon name="lock" size={17} /> {wallet?.hasPin ? "PIN" : "Set PIN"}</button>
      </div>

      <section className="ar-stats" aria-label="Wallet totals">
        <div className="ar-stat"><small>Added</small><b style={{ color: "var(--a-teal-d)" }}>{zar(addedCents)}</b></div>
        <div className="ar-stat"><small>Spent</small><b>{zar(spentCents)}</b></div>
      </section>

      <section id="history">
        <h2>Recent transactions</h2>
        <div className="ar-chips" role="group" aria-label="Filter transactions">
          {(["all", "added", "spent"] as const).map((filter) => <button type="button" className="ar-chip" key={filter} aria-pressed={transactionFilter === filter} onClick={() => setTransactionFilter(filter)}>
            {filter === "all" ? "All" : filter === "added" ? "Added" : "Spent"}
          </button>)}
        </div>
        {loading ? <Loader size={32} label="Loading transactions…" className="fm-loader--block" />
          : visibleTransactions.length === 0
            ? <div className="ar-empty">{transactions.length === 0 ? "Deposits, order payments, transfers, refunds, and wallet credits will appear here." : `No ${transactionFilter === "added" ? "incoming" : "outgoing"} transactions yet.`}</div>
            : <div>{visibleTransactions.map((transaction, index) => {
              const incoming = incomingTypes.includes(transaction.type);
              const date = new Date(transaction.created_at);
              const dateLabel = new Intl.DateTimeFormat("en-ZA", { timeZone: "Africa/Johannesburg", dateStyle: "medium" }).format(date);
              const previous = visibleTransactions[index - 1];
              const previousDateLabel = previous
                ? new Intl.DateTimeFormat("en-ZA", { timeZone: "Africa/Johannesburg", dateStyle: "medium" }).format(new Date(previous.created_at))
                : null;
              const time = new Intl.DateTimeFormat("en-ZA", { timeZone: "Africa/Johannesburg", hour: "2-digit", minute: "2-digit" }).format(date);
              return <Fragment key={transaction.id}>
                {dateLabel !== previousDateLabel && <div className="ar-day">{dateLabel}</div>}
                <div className="ar-tr">
                  <span className={`ar-ic ${incoming ? "p" : ""}`}><Icon name={transactionIcons[transaction.type]} size={18} /></span>
                  <span className="ar-tx"><b>{transactionLabels[transaction.type]}</b><small>{transaction.description}{transaction.related_wallet_id ? ` · ${transaction.related_wallet_id}` : ""} · {time}</small></span>
                  <div style={{ textAlign: "right" }}>
                    <span className={`ar-amt ${incoming ? "p" : ""}`}>{incoming ? "+" : "−"}{zar(transaction.amount_cents)}</span>
                    {(transaction.is_demo || transaction.provider === "mock") && <span className="ar-demo">DEMO / MOCK</span>}
                  </div>
                </div>
              </Fragment>;
            })}</div>}
      </section>

      <p className="ar-fine">Wallet funds are for Fetcha purchases and transfers only. Transfers cannot be reversed once completed. Keep your wallet PIN private. Demo and test-mode balances are not real funds.</p>
    </main>

    <Sheet open={walletSheet !== null} onClose={closeSheet} label={sheetTitle}>
      <h3>{sheetTitle}</h3>
      {sheetError}
      {walletSheet && unsavedNote}

      {walletSheet === "deposit" && <form onSubmit={(event) => void deposit(event)}>
        <p className="ar-sub" style={{ marginTop: 0 }}>Choose an amount and complete secure checkout. Wallet funds cannot be withdrawn to a bank account.</p>
        <div className="ar-big">R<input inputMode="decimal" value={depositAmount} onChange={(event) => setDepositAmount(event.target.value)} aria-label="Deposit amount" placeholder="50.00" disabled={busy || !savedAccount} /></div>
        <div className="ar-amts" aria-label="Suggested deposit amounts">{[50, 100, 200, 500].map((amount) =>
          <button type="button" key={amount} aria-pressed={depositNumber === amount} onClick={() => setDepositAmount(`${amount}.00`)}>R{amount}</button>)}
        </div>
        {!paymentEmail && paymentMode !== "mock" && <div className="ar-grp" style={{ marginBottom: 12 }}>
          <label className="ar-fld"><small>Email for your payment receipt</small>
            <input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required disabled={busy || !savedAccount} placeholder="you@example.com" />
          </label>
        </div>}
        <p className="ar-sub" style={{ fontSize: 13, margin: "0 0 14px" }}>Deposits are R10.00–R50,000.00 per transaction. Paystack may charge payment processing fees.</p>
        <button className="ar-btn full teal" type="submit" disabled={busy || loading || !savedAccount}>{busy ? "Starting checkout…" : paymentMode === "mock" ? "Continue to demo payment" : "Continue to secure payment"}</button>
      </form>}

      {walletSheet === "pin" && <form onSubmit={(event) => void savePin(event)}>
        <p className="ar-sub" style={{ margin: "0 0 12px" }}>Use a private six-digit PIN to confirm every wallet transfer. Fetcha staff will never ask you for it.</p>
        <div className="ar-grp">
          {wallet?.hasPin && <label className="ar-fld"><small>Current PIN</small>
            <input type="password" inputMode="numeric" autoComplete="current-password" minLength={6} maxLength={6} pattern="[0-9]{6}" value={currentPin} onChange={(event) => setCurrentPin(event.target.value)} required disabled={busy || !savedAccount} />
          </label>}
          <label className="ar-fld"><small>New six-digit PIN</small>
            <input type="password" inputMode="numeric" autoComplete="new-password" minLength={6} maxLength={6} pattern="[0-9]{6}" value={newPin} onChange={(event) => setNewPin(event.target.value)} required disabled={busy || !savedAccount} />
          </label>
          <label className="ar-fld"><small>Confirm new PIN</small>
            <input type="password" inputMode="numeric" autoComplete="new-password" minLength={6} maxLength={6} pattern="[0-9]{6}" value={confirmPin} onChange={(event) => setConfirmPin(event.target.value)} required disabled={busy || !savedAccount} />
          </label>
        </div>
        <button className="ar-btn full teal" style={{ marginTop: 16 }} type="submit" disabled={busy || loading || !savedAccount}>{busy ? "Saving PIN…" : wallet?.hasPin ? "Change PIN" : "Set PIN"}</button>
      </form>}

      {walletSheet === "transfer" && (transferReview
        ? <div>
          <div style={{ margin: "10px 0 4px" }}>
            <div className="ar-kv"><span>To</span><b>{transferReview.walletId}</b></div>
            <div className="ar-kv"><span>Amount</span><b>{zar(transferReview.amountCents)}</b></div>
            <div className="ar-kv"><span>Balance after</span><b>{zar((wallet?.balanceCents ?? 0) - transferReview.amountCents)}</b></div>
          </div>
          <p className="ar-fine">Transfers cannot be reversed once completed. A WhatsApp notice will be sent to the recipient’s verified number.</p>
          <button className="ar-btn full teal" style={{ marginTop: 14 }} type="button" aria-busy={busy} disabled={busy || !savedAccount || !wallet?.hasPin} onClick={() => void confirmTransfer()}>{busy ? "Sending…" : `Confirm and send ${zar(transferReview.amountCents)}`}</button>
          <button className="ar-btn soft full" style={{ marginTop: 8 }} type="button" disabled={busy} onClick={() => setTransferReview(null)}>Edit</button>
        </div>
        : <form onSubmit={transfer}>
          <p className="ar-sub" style={{ margin: "0 0 12px" }}>Transfers are final. Confirm the recipient’s Wallet ID carefully before sending.</p>
          {!wallet?.hasPin && <p className="ar-note warn">Set your wallet PIN before sending a transfer.</p>}
          <div className="ar-grp">
            <label className="ar-fld"><small>Recipient Wallet ID</small>
              <input autoCapitalize="characters" autoComplete="off" value={recipientWalletId} onChange={(event) => { pendingTransferKey.current = null; setRecipientWalletId(event.target.value.toUpperCase()); }} placeholder="FW-XXXXXXXXXXXX" required disabled={busy || !savedAccount} />
            </label>
            <label className="ar-fld"><small>Amount (R)</small>
              <input inputMode="decimal" value={transferAmount} onChange={(event) => { pendingTransferKey.current = null; setTransferAmount(event.target.value); }} placeholder="25.00" required disabled={busy || !savedAccount} />
            </label>
            <label className="ar-fld"><small>Wallet PIN</small>
              <input type="password" inputMode="numeric" autoComplete="current-password" minLength={6} maxLength={6} pattern="[0-9]{6}" value={transferPin} onChange={(event) => { pendingTransferKey.current = null; setTransferPin(event.target.value); }} placeholder="6 digits" required disabled={busy || !savedAccount || !wallet?.hasPin} />
            </label>
          </div>
          <p className="ar-fine">Transfers are R1.00–R5,000.00 each. A WhatsApp notice is sent to the recipient’s verified number.</p>
          <button className="ar-btn full teal" style={{ marginTop: 14 }} type="submit" disabled={busy || loading || !savedAccount || !wallet?.hasPin}>Review and send transfer</button>
        </form>)}
    </Sheet>
    {toast}
  </div>;
}
