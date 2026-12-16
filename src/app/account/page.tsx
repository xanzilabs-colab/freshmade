"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ensureCustomerSession } from "@/lib/customer-session";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { CustomerHeader } from "@/components/customer/customer-header";
import { clearClientReadCache } from "@/lib/client-read-cache";
import { CopyIdButton } from "@/components/customer/copy-id-button";
import { Loader } from "@/components/ui/loader";
import { zar } from "@/lib/money";

type Profile = { full_name: string | null; phone_e164: string | null; phone_verified: boolean; is_guest: boolean; fetcha_id: string };
type IconName = "profile" | "address" | "favourites" | "notifications" | "payments" | "wallet" | "help" | "data" | "privacy" | "driver";

export default function Account() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [message, setMessage] = useState("");
  const [hasUnreadSupport, setHasUnreadSupport] = useState(false);
  const [openSupportCount, setOpenSupportCount] = useState(0);
  const [hasUnreadMessages, setHasUnreadMessages] = useState(false);
  const [walletBalanceCents, setWalletBalanceCents] = useState<number | null>(null);
  const [favoriteCount, setFavoriteCount] = useState<number | null>(null);
  const [addressCount, setAddressCount] = useState<number | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [summaryError, setSummaryError] = useState("");

  useEffect(() => {
    void ensureCustomerSession()
      .then(() => fetch("/api/account/profile", { cache: "no-store" }))
      .then(async (response) => {
        const result = await response.json() as { profile?: Profile; error?: string };
        if (!response.ok) throw new Error(result.error ?? "Could not load your account details.");
        setProfile(result.profile ?? null);
      })
      .catch((error: unknown) => setMessage(error instanceof Error ? error.message : "Could not load your account details."));
  }, []);

  useEffect(() => {
    void ensureCustomerSession().then(() => fetch("/api/account/messages", { cache: "no-store" }))
      .then(async (response) => {
        if (!response.ok) return;
        const body = await response.json() as { unreadCount?: number };
        setHasUnreadMessages((body.unreadCount ?? 0) > 0);
      }).catch(() => undefined);
  }, []);

  useEffect(() => {
    void ensureCustomerSession().then(() => fetch("/api/support/tickets", { cache: "no-store" }))
      .then(async (response) => {
        if (!response.ok) return;
        const body = await response.json() as { tickets?: { unread?: boolean; status?: string }[] };
        const tickets = body.tickets ?? [];
        setHasUnreadSupport(tickets.some((ticket) => ticket.unread));
        setOpenSupportCount(tickets.filter((ticket) => ticket.status !== "resolved" && ticket.status !== "closed").length);
      }).catch(() => undefined);
  }, []);

  useEffect(() => {
    let active = true;
    async function readSummary() {
      await ensureCustomerSession();
      const readWallet = async () => {
        const response = await fetch("/api/account/wallet", { cache: "no-store" });
        const body = await response.json() as { wallet?: { balanceCents: number }; error?: string };
        if (!response.ok || !body.wallet) throw new Error(body.error ?? "Wallet balance is unavailable.");
        return body.wallet.balanceCents;
      };
      const readFavorites = async () => {
        const response = await fetch("/api/customer/favorites", { cache: "no-store" });
        const body = await response.json() as { vendorIds?: string[]; error?: string };
        if (!response.ok) throw new Error(body.error ?? "Could not load saved shops.");
        return body.vendorIds?.length ?? 0;
      };
      const readAddresses = async () => {
        const response = await fetch("/api/account/addresses", { cache: "no-store" });
        const body = await response.json() as { addresses?: unknown[]; error?: string };
        if (!response.ok) throw new Error(body.error ?? "Could not load saved addresses.");
        return body.addresses?.length ?? 0;
      };

      const [wallet, favorites, addresses] = await Promise.allSettled([
        readWallet(),
        readFavorites(),
        readAddresses(),
      ]);
      if (!active) return;
      const errors: string[] = [];
      if (wallet.status === "fulfilled") setWalletBalanceCents(wallet.value);
      else errors.push("Wallet balance unavailable.");
      if (favorites.status === "fulfilled") setFavoriteCount(favorites.value);
      else errors.push("Saved shop count unavailable.");
      if (addresses.status === "fulfilled") setAddressCount(addresses.value);
      else errors.push("Saved address count unavailable.");
      setSummaryError(errors.join(" "));
    }

    void readSummary()
      .catch(() => { if (active) setSummaryError("Account summary details could not be loaded."); })
      .finally(() => { if (active) setSummaryLoading(false); });
    return () => { active = false; };
  }, []);

  async function signOut() {
    if (!window.confirm("You will lose this order history unless you verified your WhatsApp number. Sign out?")) return;
    try {
      const { error } = await supabaseBrowser().auth.signOut();
      if (error) throw error;
      clearClientReadCache();
      window.location.assign("/order");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not sign out.");
    }
  }

  const name = profile?.full_name?.trim() || "Guest";
  const phone = profile?.phone_e164
    ? `${profile.phone_e164}${profile.phone_verified ? " · Verified WhatsApp" : " · Not verified"}`
    : "Your WhatsApp number is saved with your orders";

  return <div className="customer-app cm-account-page">
    <CustomerHeader />
    <main className="cm-page cm-account-hub">
      <section className="cm-account-who">
        <span className="cm-account-avatar" aria-hidden>{name.charAt(0).toUpperCase()}</span>
        <span><strong>{name}</strong><small>{phone}</small></span>
      </section>
      {profile?.fetcha_id && <div className="customer-account-fetcha-id"><span><small>Your Fetcha ID</small><strong>{profile.fetcha_id}</strong></span><CopyIdButton value={profile.fetcha_id} /></div>}
      {(!profile || profile.is_guest || !profile.full_name) && <Link className="cm-button cm-account-save" href="/account/sign-in?preserve=guest">Sign in or save your account</Link>}

      <section className="cm-account-wallet" aria-label="Fetcha wallet">
        <div className="cm-account-wallet-title"><span><AccountIcon name="wallet" />Fetcha wallet</span><small>Available balance</small></div>
        <strong className="cm-account-wallet-balance">{summaryLoading ? <Loader size={32} label="Loading wallet balance…" /> : walletBalanceCents === null ? "Unavailable" : zar(walletBalanceCents)}</strong>
        <div className="cm-account-wallet-actions">
          <Link href="/account/wallet?sheet=deposit"><AccountIcon name="wallet" />Add money</Link>
          <Link href="/account/wallet#history">Activity <ChevronIcon /></Link>
        </div>
      </section>
      <section className="cm-account-shortcuts" aria-label="Saved places">
        <Link href="/account/favourites"><AccountIcon name="favourites" /><span><strong>Favourites</strong><small>{favoriteCount === null ? "Saved shops" : `${favoriteCount} saved shop${favoriteCount === 1 ? "" : "s"}`}</small></span></Link>
        <Link href="/account/addresses"><AccountIcon name="address" /><span><strong>Addresses</strong><small>{addressCount === null ? "Saved addresses" : `${addressCount} saved`}</small></span></Link>
      </section>

      {summaryError && <p className="cm-account-summary-error" role="alert">{summaryError}</p>}
      <h2 className="cm-account-section-title">Account</h2>
      <section className="cm-account-menu" aria-label="Account settings">
        <Link className="cm-account-row" href="/account/profile"><AccountIcon name="profile" /><span>Profile<small>Name, WhatsApp and sign-in methods</small></span><ChevronIcon /></Link>
        <Link className="cm-account-row" href="/account/payments"><AccountIcon name="payments" /><span>Payments<small>Saved cards and wallet</small></span><ChevronIcon /></Link>
        <Link className="cm-account-row" href="/account/notifications"><AccountIcon name="notifications" /><span>Notifications and location<small>WhatsApp, push and location</small></span>{hasUnreadMessages && <i className="cm-account-unread" aria-label="Unread notification" />}<ChevronIcon /></Link>
      </section>

      <h2 className="cm-account-section-title">Support and privacy</h2>
      <section className="cm-account-menu" aria-label="Support and privacy">
        <Link className="cm-account-row" href="/account/help"><AccountIcon name="help" /><span>Help and complaints<small>{openSupportCount} open request{openSupportCount === 1 ? "" : "s"}</small></span>{openSupportCount > 0 && <span className="cm-account-open-count">{openSupportCount} open</span>}{hasUnreadSupport && <i className="cm-account-unread" aria-label="Unread support reply" />}<ChevronIcon /></Link>
        <Link className="cm-account-row" href="/account/privacy"><AccountIcon name="data" /><span>Privacy and data<small>Download or manage your information</small></span><ChevronIcon /></Link>
        <Link className="cm-account-row" href="/privacy"><AccountIcon name="privacy" /><span>Privacy notice<small>How Fetcha uses your information</small></span><ChevronIcon /></Link>
        <Link className="cm-account-row" href="/#/terms"><AccountIcon name="data" /><span>Terms and policies</span><ChevronIcon /></Link>
      </section>

      <section className="cm-account-portal">
        <div><strong>Own a shop?</strong><small>Sell on Fetcha in your town</small></div>
        <Link href="/vendor/login">Vendor portal</Link>
      </section>
      <Link className="cm-account-driver-link" href="/driver/apply"><AccountIcon name="driver" /><span><strong>Ride with Fetcha</strong><small>Deliver with us in your town</small></span><ChevronIcon /></Link>
      {message && <p className="cm-account-message" role="status">{message}</p>}
      <button className="cm-button cm-button--secondary cm-account-signout" type="button" onClick={() => void signOut()}><AccountIcon name="profile" /> Sign out</button>
      <p className="cm-account-version">Fetcha · Lebowakgomo</p>
    </main>
  </div>;
}

function AccountIcon({ name }: { name: IconName }) {
  const paths: Record<IconName, React.ReactNode> = {
    profile: <><circle cx="12" cy="8" r="4" /><path d="M4 21c1-4 4-6 8-6s7 2 8 6" /></>,
    address: <><path d="M12 22s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12z" /><circle cx="12" cy="10" r="2.5" /></>,
    favourites: <path d="M20.8 8.7c0 5.2-8.8 11-8.8 11S3.2 13.9 3.2 8.7A4.7 4.7 0 0 1 12 6.2a4.7 4.7 0 0 1 8.8 2.5Z" />,
    notifications: <><path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4l2-2z" /><path d="M10 21h4" /></>,
    payments: <><rect x="2.5" y="5" width="19" height="14" rx="3" /><path d="M2.5 10h19M6.5 15h4" /></>,
    wallet: <><rect x="3" y="6" width="18" height="15" rx="3" /><path d="M3 9V6a3 3 0 0 1 3-3h12M16 14h5" /><circle cx="16" cy="14" r=".7" /></>,
    help: <><circle cx="12" cy="12" r="9" /><path d="M9.5 9.3a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7M12 17h.01" /></>,
    data: <><ellipse cx="12" cy="6" rx="8" ry="3" /><path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6" /></>,
    privacy: <><path d="M12 3 20 6v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3z" /><path d="m9 12 2 2 4-4" /></>,
    driver: <><circle cx="6" cy="17" r="3" /><circle cx="18" cy="17" r="3" /><path d="M9 17h6l-3-8H9M15 9h3l1 5" /></>,
  };
  return <svg className="cm-account-row-icon" viewBox="0 0 24 24" aria-hidden="true">{paths[name]}</svg>;
}

function ChevronIcon() {
  return <svg className="cm-account-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg>;
}
