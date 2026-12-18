"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ensureCustomerSession } from "@/lib/customer-session";
import { GoogleIdentitySettings } from "@/components/auth/google-identity-settings";
import { CustomerHeader } from "./customer-header";
import { AccountBack, Icon } from "./account-ui";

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

  const initial = (name.trim() || profile?.full_name?.trim() || "G").charAt(0).toUpperCase();

  return <div className="customer-app ar">
    <CustomerHeader />
    <main className="ar-page">
      <AccountBack />
      <div className="ar-avbig">
        <div className="ar-av" aria-hidden="true">{initial}<span className="ar-cam"><Icon name="camera" size={14} /></span></div>
      </div>
      <h1 style={{ textAlign: "center" }}>Profile</h1>

      <h2>Personal info</h2>
      <form id="ar-profile-form" onSubmit={(event) => void save(event)}>
        <div className="ar-grp">
          <label className="ar-fld"><small>Name</small>
            <input required minLength={2} maxLength={80} autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <div className="ar-fld"><small>WhatsApp</small>
            <div className="ar-ro">{profile?.phone_e164 ?? "Not linked"}
              {profile?.phone_verified && <span className="ar-pill"><Icon name="check" size={11} strokeWidth={3} /> Verified</span>}
            </div>
            {profile && !profile.phone_verified && <Link className="ar-textlink" style={{ textAlign: "left", padding: "6px 0 0", fontSize: 14 }} href="/account/sign-in?link=whatsapp">Link and verify WhatsApp</Link>}
          </div>
          <div className="ar-fld"><small>Email</small>
            <div className="ar-ro" style={{ color: "var(--a-ink2)" }}>{profile?.email ?? "Not linked"}</div>
          </div>
        </div>
      </form>

      <h2>Sign-in methods</h2>
      <div className="ar-grp">
        <div className="ar-gwrap">{profile ? <GoogleIdentitySettings app="customer" /> : <span className="ar-sub" style={{ margin: 0 }}>Loading…</span>}</div>
      </div>

      {error && <p className="ar-msg err" role="alert">{error}</p>}
      {message && <p className="ar-msg ok" role="status">{message}</p>}
      {profile && !profile.phone_verified && <p className="ar-note warn">Verify your WhatsApp number to recover your order history on another phone.</p>}

      <div className="ar-stick">
        <button className="ar-btn full" type="submit" form="ar-profile-form" aria-busy={busy} disabled={busy || !profile}>{busy ? "Saving…" : "Save profile"}</button>
        <Link className="ar-textlink" href="/account/sign-in">Sign in or recover your account</Link>
      </div>
    </main>
  </div>;
}
