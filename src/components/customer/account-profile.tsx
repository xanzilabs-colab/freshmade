"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ensureCustomerSession } from "@/lib/customer-session";
import { GoogleIdentitySettings } from "@/components/auth/google-identity-settings";
import { CustomerHeader, CustomerPageBack } from "./customer-header";
import { CopyIdButton } from "./copy-id-button";

type Profile = { full_name: string | null; phone_e164: string | null; phone_verified: boolean; is_guest: boolean; email: string | null; fetcha_id: string };

export function AccountProfile() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    void ensureCustomerSession().then(() => fetch("/api/account/profile")).then(async (response) => {
      const body = await response.json() as { profile?: Profile; error?: string };
      if (!response.ok || !body.profile) throw new Error(body.error ?? "Could not load your profile.");
      setProfile(body.profile);
      setName(body.profile.full_name ?? "");
    }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load your profile."));
  }, []);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await ensureCustomerSession();
      const response = await fetch("/api/account/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fullName: name }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not save your profile.");
      setMessage("Your name was saved.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not save your profile."); }
    finally { setBusy(false); }
  }

  return <div className="customer-app">
    <CustomerHeader />
    <main className="cm-page cm-settings-page">
      <CustomerPageBack />
      <div className="cm-page-heading"><p className="cm-eyebrow">YOUR DETAILS</p><h1>Profile</h1></div>
      <form className="cm-settings-card cm-settings-form" onSubmit={(event) => void save(event)}>
        <label className="cm-form-field">Name<input className="cm-input" required minLength={2} maxLength={80} value={name} onChange={(event) => setName(event.target.value)} /></label>
        <div><strong className="text-sm">WhatsApp</strong><p className="cm-settings-field-value">{profile?.phone_e164 ?? "Not linked"} {profile?.phone_verified ? "· Verified" : "· Not verified"}</p></div>
        {profile?.email && <div><strong className="text-sm">Email</strong><p className="cm-settings-field-value">{profile.email}</p></div>}
        {profile?.fetcha_id && <div className="customer-account-fetcha-id"><span><small>Your Fetcha ID</small><strong>{profile.fetcha_id}</strong></span><CopyIdButton value={profile.fetcha_id} /></div>}
        {!profile?.phone_verified && <>
          <p className="cm-settings-warning">Verify your WhatsApp number to recover your order history on another phone.</p>
          <Link className="cm-settings-inline text-center" href="/account/sign-in?link=whatsapp">Link and verify WhatsApp</Link>
        </>}
        {profile && <GoogleIdentitySettings app="customer" />}
        {error && <p className="cm-form-error" role="alert">{error}</p>}
        {message && <p className="cm-form-success" role="status">{message}</p>}
        <button className="cm-button" aria-busy={busy} disabled={busy}>{busy ? "Saving..." : "Save profile"}</button>
        <Link className="cm-settings-inline text-center" href="/account/sign-in">Sign in or recover your account</Link>
      </form>
    </main>
  </div>;
}
