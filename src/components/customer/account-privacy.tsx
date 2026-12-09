"use client";

import Link from "next/link";
import { useState } from "react";
import { ensureCustomerSession } from "@/lib/customer-session";
import { CustomerHeader, CustomerPageBack } from "./customer-header";

export function AccountPrivacy() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function requestDeletion() {
    if (!window.confirm("Request deletion of your account data? Some order records may need to be retained for legal reasons.")) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await ensureCustomerSession();
      const response = await fetch("/api/account/delete", { method: "POST" });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not submit your deletion request.");
      setMessage("Your deletion request has been recorded.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not submit your deletion request."); }
    finally { setBusy(false); }
  }

  return <div className="customer-app">
    <CustomerHeader />
    <main className="cm-page cm-settings-page">
      <CustomerPageBack />
      <div className="cm-page-heading"><p className="cm-eyebrow">YOUR INFORMATION</p><h1>Privacy and my data</h1></div>
      <section className="cm-settings-card cm-settings-section">
        <p>We use your account, contact, address and order information to help vendors fulfil orders and to provide order updates. Your delivery location is only shared with people involved in fulfilling that order. We do not sell your personal information.</p>
        <a className="cm-button cm-button--secondary w-full" href="/api/account/export">Download my account data</a>
        <button type="button" className="cm-link-button cm-link-button--danger justify-self-start" aria-busy={busy} disabled={busy} onClick={() => void requestDeletion()}>{busy ? "Submitting request..." : "Request account deletion"}</button>
        {message && <p className="cm-form-success" role="status">{message}</p>}
        {error && <p className="cm-form-error" role="alert">{error}</p>}
        <p className="cm-settings-note">Some order and accounting information may be retained when required by law.</p>
        <Link className="cm-settings-inline" href="/privacy">Read the privacy notice</Link>
      </section>
    </main>
  </div>;
}
