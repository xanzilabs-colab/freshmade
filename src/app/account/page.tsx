"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ensureCustomerSession } from "@/lib/customer-session";
import { Capacitor } from "@capacitor/core";
import { supabaseBrowser } from "@/lib/supabase/browser";
import {
  cachedFetch,
  clearClientReadCache,
  peekCachedJson,
  refreshCachedFetch,
  subscribeClientReadCache,
  type CachePolicy,
} from "@/lib/client-read-cache";
import { Loader } from "@/components/ui/loader";
import { zar } from "@/lib/money";
import { CopyBtn, Icon, NavRow, useToast } from "@/components/customer/account-ui";
import appConfig from "../../../config/fetcha-apps.json";
import { openAppLink } from "@/lib/open-app-link";
import { deleteFirebaseWebPushTokenOnSignOut } from "@/lib/firebase-web-push-client";

type Profile = { full_name: string | null; phone_e164: string | null; phone_verified: boolean; is_guest: boolean; fetcha_id: string };
type ProfileResponse = { profile?: Profile; error?: string };
type MessagesResponse = { unreadCount?: number; error?: string };
type TicketsResponse = { tickets?: { unread?: boolean; status?: string }[]; error?: string };
type WalletSummaryResponse = { wallet?: { balanceCents: number }; error?: string };
type FavoritesResponse = { vendorIds?: string[]; error?: string };
type AddressesResponse = { addresses?: unknown[]; error?: string };

const ACCOUNT_CACHE_POLICY = {
  maxAgeMs: 15_000,
  staleWhileRevalidateMs: 7 * 24 * 60 * 60_000,
  cacheNoStore: true,
  persist: true,
};

async function customerCachePolicy(): Promise<CachePolicy> {
  await ensureCustomerSession();
  const { data, error } = await supabaseBrowser().auth.getSession();
  if (error) throw error;
  const scope = data.session?.user.id;
  if (!scope) throw new Error("Could not identify the customer account for cached data.");
  return { ...ACCOUNT_CACHE_POLICY, scope };
}

async function readAccountJson<T extends { error?: string }>(url: string, policy: CachePolicy, forceRefresh: boolean) {
  const request = forceRefresh ? refreshCachedFetch : cachedFetch;
  const response = await request(url, { cache: "no-store" }, policy);
  const body = await response.json() as T;
  if (!response.ok) throw new Error(body.error ?? "Could not load your account details.");
  return body;
}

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
  const router = useRouter();

  useEffect(() => {
    let active = true;
    let policy: CachePolicy | null = null;
    const urls = [
      "/api/account/profile",
      "/api/account/messages",
      "/api/support/tickets",
      "/api/account/wallet",
      "/api/customer/favorites",
      "/api/account/addresses",
    ] as const;
    const applyCached = (url: string) => {
      if (!policy) return false;
      if (url === urls[0]) {
        const cached = peekCachedJson<ProfileResponse>(url, policy);
        if (!cached) return false;
        setProfile(cached.profile ?? null);
        return true;
      }
      if (url === urls[1]) {
        const cached = peekCachedJson<MessagesResponse>(url, policy);
        if (!cached) return false;
        setHasUnreadMessages((cached.unreadCount ?? 0) > 0);
        return true;
      }
      if (url === urls[2]) {
        const cached = peekCachedJson<TicketsResponse>(url, policy);
        if (!cached) return false;
        const tickets = cached.tickets ?? [];
        setHasUnreadSupport(tickets.some((ticket) => ticket.unread));
        setOpenSupportCount(tickets.filter((ticket) => ticket.status !== "resolved" && ticket.status !== "closed").length);
        return true;
      }
      if (url === urls[3]) {
        const cached = peekCachedJson<WalletSummaryResponse>(url, policy);
        if (!cached?.wallet) return false;
        setWalletBalanceCents(cached.wallet.balanceCents);
        return true;
      }
      if (url === urls[4]) {
        const cached = peekCachedJson<FavoritesResponse>(url, policy);
        if (!cached) return false;
        setFavoriteCount(cached.vendorIds?.length ?? 0);
        return true;
      }
      if (url === urls[5]) {
        const cached = peekCachedJson<AddressesResponse>(url, policy);
        if (!cached) return false;
        setAddressCount(cached.addresses?.length ?? 0);
        return true;
      }
      return false;
    };
    const unsubscribe = subscribeClientReadCache((url, scope) => {
      if (scope === policy?.scope) applyCached(url);
    });

    async function load(forceRefresh: boolean) {
      if (!policy) return;
      const currentPolicy = policy;
      const read = <T extends { error?: string }>(url: string) => readAccountJson<T>(url, currentPolicy, forceRefresh);
      const [profileResult, messagesResult, ticketsResult, walletResult, favoritesResult, addressesResult] = await Promise.allSettled([
        read<ProfileResponse>(urls[0]),
        read<MessagesResponse>(urls[1]),
        read<TicketsResponse>(urls[2]),
        read<WalletSummaryResponse>(urls[3]),
        read<FavoritesResponse>(urls[4]),
        read<AddressesResponse>(urls[5]),
      ]);
      if (!active) return;
      if (profileResult.status === "fulfilled") setProfile(profileResult.value.profile ?? null);
      else setMessage(profileResult.reason instanceof Error ? profileResult.reason.message : "Could not load your account details.");
      if (messagesResult.status === "fulfilled") setHasUnreadMessages((messagesResult.value.unreadCount ?? 0) > 0);
      if (ticketsResult.status === "fulfilled") {
        const tickets = ticketsResult.value.tickets ?? [];
        setHasUnreadSupport(tickets.some((ticket) => ticket.unread));
        setOpenSupportCount(tickets.filter((ticket) => ticket.status !== "resolved" && ticket.status !== "closed").length);
      }
      const errors: string[] = [];
      if (walletResult.status === "fulfilled" && walletResult.value.wallet) setWalletBalanceCents(walletResult.value.wallet.balanceCents);
      else errors.push("Wallet balance unavailable.");
      if (favoritesResult.status === "fulfilled") setFavoriteCount(favoritesResult.value.vendorIds?.length ?? 0);
      else errors.push("Saved shop count unavailable.");
      if (addressesResult.status === "fulfilled") setAddressCount(addressesResult.value.addresses?.length ?? 0);
      else errors.push("Saved address count unavailable.");
      setSummaryError(errors.join(" "));
    }

    const onVisibilityChange = () => {
      if (document.visibilityState !== "visible") return;
      void customerCachePolicy().then(async (nextPolicy) => {
        if (!active) return;
        if (policy?.scope !== nextPolicy.scope) {
          clearClientReadCache({ preservePublic: true });
          policy = nextPolicy;
          for (const url of urls) applyCached(url);
        }
        await load(true);
      }).catch((error: unknown) => {
        if (active) setSummaryError(error instanceof Error ? error.message : "Account details could not be refreshed.");
      });
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    void customerCachePolicy().then(async (nextPolicy) => {
      if (!active) return;
      policy = nextPolicy;
      let hasCachedSummary = false;
      for (const url of urls) {
        const hasCached = applyCached(url);
        if (url === urls[3] || url === urls[4] || url === urls[5]) hasCachedSummary = hasCached || hasCachedSummary;
      }
      if (hasCachedSummary) setSummaryLoading(false);
      await load(false);
    }).catch((error: unknown) => {
      if (active) {
        setMessage(error instanceof Error ? error.message : "Could not load your account details.");
        setSummaryError("Account summary details could not be loaded.");
      }
    }).finally(() => {
      if (active) setSummaryLoading(false);
    });
    return () => {
      active = false;
      unsubscribe();
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  async function signOut() {
    if (!window.confirm("You will lose this order history unless you verified your WhatsApp number. Sign out?")) return;
    try {
      await deleteFirebaseWebPushTokenOnSignOut();
      const { error } = await supabaseBrowser().auth.signOut();
      if (error) throw error;
      clearClientReadCache({ preservePublic: true });
      router.replace("/order");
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

  return <div className="customer-app ar ar-account-home">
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
