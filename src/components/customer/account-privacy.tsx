"use client";

import Link from "next/link";
import { useState } from "react";

export function AccountPrivacy() {
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function requestDeletion() {
    if (!window.confirm("Request deletion of your account data? Some order records may need to be retained for legal reasons.")) return;
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/account/delete", { method: "POST" });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not submit your deletion request.");
      setMessage("Your deletion request has been recorded.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not submit your deletion request."); }
  }

  return <main className="mx-auto max-w-xl px-4 py-8 pb-40">
    <Link href="/account" className="font-bold text-[var(--primary-700)]">← Account</Link>
    <h1 className="my-7 text-3xl font-black">Privacy and my data</h1>
    <section className="card space-y-4 p-5">
      <p className="text-sm leading-6 text-[var(--text-2)]">We use your account, contact, address and order information to help vendors fulfil orders and to provide order updates. Your delivery location is only shared with people involved in fulfilling that order. We do not sell your personal information.</p>
      <a className="btn btn-secondary w-full" href="/api/account/export">Download my account data</a>
      <button className="w-full py-3 text-sm font-bold text-[var(--danger)] underline" onClick={() => void requestDeletion()}>Request account deletion</button>
      {message && <p className="text-sm text-[var(--success)]" role="status">{message}</p>}
      {error && <p className="text-sm text-[var(--danger)]" role="alert">{error}</p>}
      <p className="text-xs text-[var(--muted)]">Some order and accounting information may be retained when required by law.</p>
    </section>
  </main>;
}
