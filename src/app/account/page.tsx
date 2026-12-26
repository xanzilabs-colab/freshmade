"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ensureCustomerSession } from "@/lib/customer-session";
import { Capacitor } from "@capacitor/core";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { clearClientReadCache } from "@/lib/client-read-cache";
import { Loader } from "@/components/ui/loader";
import { zar } from "@/lib/money";
import { CopyBtn, Icon, NavRow, useToast } from "@/components/customer/account-ui";
import appConfig from "../../../config/fetcha-apps.json";
import { openAppLink } from "@/lib/open-app-link";

type Profile = { full_name: string | null; phone_e164: string | null; phone_verified: boolean; is_guest: boolean; fetcha_id: string };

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
  const { show, toast } = useToast();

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
  const isGuest = !profile || profile.is_guest || !profile.full_name;
  const vendorHost = appConfig.androidApps.find((app) => app.role === "vendor")?.host;
  const driverHost = appConfig.androidApps.find((app) => app.role === "driver")?.host;
  if (!vendorHost || !driverHost) throw new Error("Fetcha app-link configuration is incomplete.");

  return <div className="customer-app ar">
    <main className="ar-page">
      <section className="ar-who">
        <span className="ar-av" aria-hidden>{name.charAt(0).toUpperCase()}</span>
        <div className="ar-who-t"><b>{name}</b><span>{phone}</span></div>
      </section>

      {profile?.fetcha_id && <div className="ar-idc">
        <div><small>Your Fetcha ID</small><b>{profile.fetcha_id}</b></div>
        <CopyBtn value={profile.fetcha_id} label="Copy Fetcha ID" onCopied={show} />
      </div>}

      {isGuest && <div className="ar-note">
        <Icon name="shield" size={18} />
        <span>Save your account to keep your orders and wallet. <Link href="/account/sign-in?preserve=guest">Sign in or save your account</Link></span>
      </div>}

      <section className="ar-wal" aria-label="Fetcha wallet">
        <small><Icon name="wallet" size={15} /> Fetcha wallet</small>
        <div className="ar-bal">{summaryLoading ? <Loader size={32} label="Loading wallet balance…" /> : walletBalanceCents === null ? "Unavailable" : zar(walletBalanceCents)}</div>
        <div className="ar-bt">
          <Link className="ar-btn w" href="/account/wallet?sheet=deposit"><Icon name="plus" size={17} /> Add money</Link>
          <Link className="ar-btn g" href="/account/wallet#history">Activity</Link>
        </div>
      </section>

      <section className="ar-shelf" aria-label="Saved places">
        <Link className="ar-sc" href="/account/favourites">
          <span><Icon name="heart" size={24} /></span>
          <div><b>Favourites</b><small>{favoriteCount === null ? "Saved shops" : `${favoriteCount} saved shop${favoriteCount === 1 ? "" : "s"}`}</small></div>
        </Link>
        <Link className="ar-sc" href="/account/addresses">
          <span><Icon name="pin" size={24} /></span>
          <div><b>Addresses</b><small>{addressCount === null ? "Saved addresses" : `${addressCount} saved`}</small></div>
        </Link>
      </section>

      {summaryError && <p className="ar-msg err" role="alert">{summaryError}</p>}

      <h2>Account</h2>
      <section className="ar-grp" aria-label="Account settings">
        <NavRow href="/account/profile" icon="user" title="Profile" sub="Name, WhatsApp, Google" />
        <NavRow href="/account/payments" icon="card" title="Payments" sub="Saved cards and Fetcha wallet" />
        <NavRow href="/account/notifications" icon="bell" title="Notifications and location" sub="WhatsApp, push, location" dot={hasUnreadMessages} dotLabel="Unread notification" />
      </section>

      <h2>Support and privacy</h2>
      <section className="ar-grp" aria-label="Support and privacy">
        <NavRow
          href="/account/help" icon="help" title="Help and complaints"
          sub={`${openSupportCount} open request${openSupportCount === 1 ? "" : "s"}`}
          right={openSupportCount > 0 ? <span className="ar-pill">{openSupportCount} open</span> : undefined}
          dot={hasUnreadSupport} dotLabel="Unread support reply"
        />
        <NavRow href="/account/privacy" icon="shield" title="Privacy and data" sub="Permissions, download or delete" />
        <NavRow href="/#/terms" icon="file" title="Terms and policies" />
      </section>

      <div className="ar-promo">
        <div><b>Own a shop?</b><span>Sell on Fetcha in your town</span></div>
        <a className="ar-btn sm" href={`https://${vendorHost}/vendor/login`} onClick={(event) => {
          if (!Capacitor.isNativePlatform()) return;
          event.preventDefault();
          void openAppLink(`https://${vendorHost}/vendor/login`);
        }}>Vendor portal</a>
      </div>
      <div className="ar-grp" style={{ marginTop: 10 }}>
        <a href={`https://${driverHost}/driver/apply`} onClick={(event) => {
          if (!Capacitor.isNativePlatform()) return;
          event.preventDefault();
          void openAppLink(`https://${driverHost}/driver/apply`);
        }} className="ar-row">
          <span className="ar-ic"><Icon name="bike" size={19} /></span>
          <span className="ar-tx"><b>Ride with Fetcha</b><small>Deliver with us in your town</small></span>
          <span className="ar-ch"><Icon name="chev" size={18} /></span>
        </a>
      </div>

      {message && <p className="ar-msg err" role="status">{message}</p>}
      <button className="ar-out" type="button" onClick={() => void signOut()}>Sign out</button>
      <p className="ar-ver">Fetcha · Lebowakgomo</p>
    </main>
    {toast}
  </div>;
}
