"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ensureCustomerSession } from "@/lib/customer-session";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { CustomerHeader } from "@/components/customer/customer-header";

type Profile = { full_name: string | null; phone_e164: string | null; phone_verified: boolean; is_guest: boolean };

export default function Account() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [message, setMessage] = useState("");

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

  async function requestDeletion() {
    const okay = window.confirm("Request deletion of your account data? Some order records may need to be retained for legal reasons.");
    if (!okay) return;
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
      window.location.assign("/order");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not sign out.");
    }
  }

  return <div className="customer-app cm-account-page">
    <CustomerHeader />
    <main className="cm-page">
      <section className="cm-account-hero">
        <p className="cm-eyebrow">YOUR FRESHMADE</p>
        <h1>{profile?.full_name ? `Hello, ${profile.full_name.split(" ")[0]}` : "Your account"}</h1>
        <p>{profile?.phone_e164 ? `${profile.phone_e164}${profile.phone_verified ? " · WhatsApp verified" : " · WhatsApp not verified"}` : "Manage your profile, delivery addresses and order updates."}</p>
      </section>
      <section className="cm-account-links" aria-label="Account settings">
        <Link className="cm-account-link" href="/account/profile"><span className="cm-account-link-icon" aria-hidden>◉</span><span><strong>Profile</strong><small>Your name and WhatsApp details</small></span><b aria-hidden>→</b></Link>
        <Link className="cm-account-link" href="/account/addresses"><span className="cm-account-link-icon" aria-hidden>⌖</span><span><strong>Saved addresses</strong><small>Delivery points and driver directions</small></span><b aria-hidden>→</b></Link>
        <Link className="cm-account-link" href="/account/notifications"><span className="cm-account-link-icon" aria-hidden>♧</span><span><strong>Notifications</strong><small>Push and WhatsApp order updates</small></span><b aria-hidden>→</b></Link>
        <Link className="cm-account-link" href="/account/sign-in"><span className="cm-account-link-icon" aria-hidden>↗</span><span><strong>Save or recover your account</strong><small>Keep your order history when you change phones</small></span><b aria-hidden>→</b></Link>
      </section>
      <section className="cm-settings-card cm-account-privacy">
        <h2>Privacy and data</h2>
        <p>Review how your information is used or request deletion of your account data.</p>
        <div><Link className="cm-link-button" href="/account/privacy">Manage my data</Link><Link className="cm-link-button" href="/privacy">Privacy notice</Link></div>
        <button className="cm-link-button cm-link-button--danger" type="button" onClick={() => void requestDeletion()}>Request account deletion</button>
      </section>
      {message && <p className="cm-settings-note" role="status">{message}</p>}
      <button className="cm-button cm-button--secondary cm-account-signout" type="button" onClick={() => void signOut()}>Sign out</button>
    </main>
  </div>;
}
