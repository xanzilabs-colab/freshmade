"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ensureCustomerSession } from "@/lib/customer-session";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { CustomerHeader } from "@/components/customer/customer-header";
import { clearClientReadCache } from "@/lib/client-read-cache";
import { CopyIdButton } from "@/components/customer/copy-id-button";

type Profile = { full_name: string | null; phone_e164: string | null; phone_verified: boolean; is_guest: boolean; fetcha_id: string };
type IconName = "profile" | "address" | "favourites" | "notifications" | "payments" | "wallet" | "help" | "data" | "privacy" | "delete";

export default function Account() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [message, setMessage] = useState("");
  const [hasUnreadSupport, setHasUnreadSupport] = useState(false);
  const [hasUnreadMessages, setHasUnreadMessages] = useState(false);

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
        const body = await response.json() as { tickets?: { unread?: boolean }[] };
        setHasUnreadSupport((body.tickets ?? []).some((ticket) => ticket.unread));
      }).catch(() => undefined);
  }, []);

  async function requestDeletion() {
    if (!window.confirm("Request deletion of your account data? Some order records may need to be retained for legal reasons.")) return;
    try {
      await ensureCustomerSession();
      const response = await fetch("/api/account/delete", { method: "POST" });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not submit your request.");
      setMessage("Your data deletion request has been recorded.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not submit your request.");
    }
  }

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
    <main className="cm-page">
      <div className="cm-page-heading"><h1>Account</h1></div>
      <section className="cm-account-who">
        <span className="cm-account-avatar" aria-hidden>{name.charAt(0).toUpperCase()}</span>
        <span><strong>{name}</strong><small>{phone}</small></span>
      </section>
      {profile?.fetcha_id && <div className="customer-account-fetcha-id"><span><small>Your Fetcha ID</small><strong>{profile.fetcha_id}</strong></span><CopyIdButton value={profile.fetcha_id} /></div>}
      {!profile?.full_name && <Link className="cm-button cm-account-save" href="/account/sign-in">Sign in or save my account</Link>}
      <section className="cm-account-menu" aria-label="Account settings">
        <Link className="cm-account-row" href="/account/profile"><AccountIcon name="profile" /><span>Profile</span><ChevronIcon /></Link>
        <Link className="cm-account-row" href="/account/addresses"><AccountIcon name="address" /><span>Saved addresses</span><ChevronIcon /></Link>
        <Link className="cm-account-row" href="/account/favourites"><AccountIcon name="favourites" /><span>Favourites</span><ChevronIcon /></Link>
        <Link className="cm-account-row" href="/account/payments"><AccountIcon name="payments" /><span>Payments</span><ChevronIcon /></Link>
        <Link className="cm-account-row" href="/account/wallet"><AccountIcon name="wallet" /><span>Fetcha wallet</span><ChevronIcon /></Link>
        <Link className="cm-account-row" href="/account/notifications"><AccountIcon name="notifications" /><span>Notifications and location</span>{hasUnreadMessages && <i className="cm-account-unread" aria-label="Unread notification" />}<ChevronIcon /></Link>
        <Link className="cm-account-row" href="/account/help"><AccountIcon name="help" /><span>Help and complaints</span>{hasUnreadSupport && <i className="cm-account-unread" aria-label="Unread support reply" />}<ChevronIcon /></Link>
      </section>
      <section className="cm-account-menu cm-account-privacy-menu">
        <h2>Privacy and data</h2>
        <Link className="cm-account-row" href="/account/privacy"><AccountIcon name="data" /><span>Manage my data</span><ChevronIcon /></Link>
        <Link className="cm-account-row" href="/privacy"><AccountIcon name="privacy" /><span>Read the privacy notice</span><ChevronIcon /></Link>
        <button className="cm-account-row is-danger" type="button" onClick={() => void requestDeletion()}><AccountIcon name="delete" /><span>Request account deletion</span><ChevronIcon /></button>
      </section>
      {message && <p className="cm-account-message" role="status">{message}</p>}
      <button className="cm-button cm-button--secondary cm-account-signout" type="button" onClick={() => void signOut()}><AccountIcon name="profile" /> Sign out</button>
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
    delete: <><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" /><path d="M10 10v6m4-6v6" /></>,
  };
  return <svg className="cm-account-row-icon" viewBox="0 0 24 24" aria-hidden="true">{paths[name]}</svg>;
}

function ChevronIcon() {
  return <svg className="cm-account-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg>;
}
