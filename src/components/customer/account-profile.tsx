"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ensureCustomerSession } from "@/lib/customer-session";

type Profile = { full_name: string | null; phone_e164: string | null; phone_verified: boolean; is_guest: boolean; email: string | null };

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

  return <main className="mx-auto max-w-xl px-4 py-8 pb-40">
    <Link href="/account" className="font-bold text-[var(--primary-700)]">← Account</Link>
    <h1 className="my-7 text-3xl font-black">Profile</h1>
    <form className="card space-y-4 p-5" onSubmit={(event) => void save(event)}>
      <label className="block text-sm font-semibold">Name<input className="field mt-1" required minLength={2} maxLength={80} value={name} onChange={(event) => setName(event.target.value)} /></label>
      <div className="text-sm"><span className="font-semibold">WhatsApp</span><p className="mt-1 text-[var(--text-2)]">{profile?.phone_e164 ?? "Not linked"} {profile?.phone_verified ? "· Verified" : "· Not verified"}</p></div>
      {profile?.email && <div className="text-sm"><span className="font-semibold">Email</span><p className="mt-1 text-[var(--text-2)]">{profile.email}</p></div>}
      {!profile?.phone_verified && <p className="rounded-xl bg-[var(--warn-bg)] p-3 text-sm text-[var(--warn)]">Verify your WhatsApp number to recover your order history on another phone.</p>}
      {error && <p className="text-sm text-[var(--danger)]" role="alert">{error}</p>}
      {message && <p className="text-sm text-[var(--success)]" role="status">{message}</p>}
      <button className="btn btn-primary w-full" disabled={busy}>{busy ? "Saving..." : "Save profile"}</button>
      <Link className="block text-center text-sm font-bold underline" href="/account/sign-in">Sign in or recover your account</Link>
    </form>
  </main>;
}
