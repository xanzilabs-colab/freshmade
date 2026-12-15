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
    <main className="cm-page cm-settings-page cm-account-profile-page">
      <CustomerPageBack />
      <header className="cm-profile-heading">
        <span className="cm-profile-avatar" aria-hidden="true">{(profile?.full_name?.trim() || "G").charAt(0).toUpperCase()}</span>
        <h1>Profile</h1>
      </header>
      <h2 className="cm-account-section-title">Personal info</h2>
      <form className="cm-profile-form" onSubmit={(event) => void save(event)}>
        <section className="cm-settings-card cm-profile-fields">
          <label className="cm-form-field">Name
            <input className="cm-input" required minLength={2} maxLength={80} autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <div className="cm-profile-detail">
            <strong>WhatsApp</strong>
            <p>{profile?.phone_e164 ?? "Not linked"}{profile?.phone_verified && <span className="cm-profile-verified">Verified</span>}</p>
            {!profile?.phone_verified && <Link className="cm-settings-inline" href="/account/sign-in?link=whatsapp">Link and verify WhatsApp</Link>}
          </div>
          <div className="cm-profile-detail">
            <strong>Email</strong>
            <p>{profile?.email ?? "Not linked"}</p>
          </div>
          {profile?.fetcha_id && <div className="cm-profile-detail cm-profile-id">
            <span><strong>Fetcha ID</strong><b>{profile.fetcha_id}</b></span>
            <CopyIdButton value={profile.fetcha_id} />
          </div>}
        </section>
        {error && <p className="cm-form-error" role="alert">{error}</p>}
        {message && <p className="cm-form-success" role="status">{message}</p>}
        {!profile?.phone_verified && <p className="cm-settings-warning">Verify your WhatsApp number to recover your order history on another phone.</p>}
        <div className="cm-profile-sticky">
          <button className="cm-button w-full" aria-busy={busy} disabled={busy || !profile}>{busy ? "Saving…" : "Save profile"}</button>
          <Link className="cm-settings-inline" href="/account/sign-in">Sign in or recover your account</Link>
        </div>
      </form>
      {profile && <GoogleIdentitySettings app="customer" />}
    </main>
  </div>;
}
