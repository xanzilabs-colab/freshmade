"use client";

import Link from "next/link";
import { useState } from "react";
import { ensureCustomerSession } from "@/lib/customer-session";
import { CustomerHeader, CustomerPageBack } from "./customer-header";

export function AccountPrivacy() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);

  async function requestDeletion() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await ensureCustomerSession();
      const response = await fetch("/api/account/delete", { method: "POST" });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not submit your deletion request.");
      setMessage("Your deletion request has been recorded.");
      setConfirmOpen(false);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not submit your deletion request."); }
    finally { setBusy(false); }
  }

  return <div className="customer-app">
    <CustomerHeader />
    <main className="cm-page cm-settings-page cm-account-privacy-page">
      <CustomerPageBack />
      <div className="cm-page-heading"><p className="cm-eyebrow">YOUR INFORMATION</p><h1>Privacy and data</h1></div>
      <p className="cm-account-page-intro">You are in control of what Fetcha knows and keeps.</p>
      <h2 className="cm-account-section-title">Permissions</h2>
      <section className="cm-settings-card cm-privacy-info-card">
        <span className="cm-privacy-card-icon"><PrivacyCameraIcon /></span>
        <div><strong>Camera and photos</strong><p>Choose photos or documents when you attach them to a help request. Your device may ask for access when you do.</p></div>
      </section>
      <section className="cm-settings-card cm-privacy-info-card">
        <span className="cm-privacy-card-icon"><PrivacyLocationIcon /></span>
        <div><strong>Location</strong><p>Manage location access for nearby shops and delivery addresses.</p><Link href="/account/notifications">Manage location settings</Link></div>
      </section>
      <h2 className="cm-account-section-title">Your data</h2>
      <section className="cm-settings-card cm-settings-section cm-privacy-data-card">
        <p>We use your account, contact, address and order information to help vendors fulfil orders and to provide order updates. Your delivery location is only shared with people involved in fulfilling that order. We do not sell your personal information.</p>
        <a className="cm-button cm-button--secondary w-full" href="/api/account/export"><PrivacyDownloadIcon />Download my data</a>
        <Link className="cm-privacy-document-link" href="/privacy"><PrivacyDocumentIcon />Privacy policy<span aria-hidden="true">›</span></Link>
        <Link className="cm-privacy-document-link" href="/#/terms"><PrivacyDocumentIcon />Terms of service<span aria-hidden="true">›</span></Link>
        <p className="cm-settings-note">Some order and accounting information may be retained when required by law.</p>
      </section>
      <h2 className="cm-account-section-title">Danger zone</h2>
      <section className="cm-privacy-danger">
        <strong>Delete my account</strong>
        <p>Request deletion of your account and personal information. Some records may need to be retained for legal reasons.</p>
        <button type="button" className="cm-button cm-button--danger w-full" aria-busy={busy} disabled={busy} onClick={() => setConfirmOpen(true)}>Request account deletion</button>
      </section>
      {message && <p className="cm-form-success" role="status">{message}</p>}
      {error && <p className="cm-form-error" role="alert">{error}</p>}
      {confirmOpen && <div className="cm-account-sheet-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setConfirmOpen(false); }}>
        <section className="cm-account-confirm-sheet" role="dialog" aria-modal="true" aria-labelledby="cm-delete-account-title">
          <div className="cm-wallet-sheet-grab" />
          <h2 id="cm-delete-account-title">Delete your account?</h2>
          <p>Your deletion request will be recorded. Some order and accounting information may need to be retained by law.</p>
          {error && <p className="cm-form-error" role="alert">{error}</p>}
          <button type="button" className="cm-button cm-button--danger w-full" aria-busy={busy} disabled={busy} onClick={() => void requestDeletion()}>{busy ? "Submitting request…" : "Yes, request deletion"}</button>
          <button type="button" className="cm-button cm-button--secondary w-full" disabled={busy} onClick={() => setConfirmOpen(false)}>Keep my account</button>
        </section>
      </div>}
    </main>
  </div>;
}

function PrivacyCameraIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v12H4z" /><circle cx="12" cy="13" r="3.5" /></svg>;
}

function PrivacyLocationIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></svg>;
}

function PrivacyDownloadIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 20h16" /></svg>;
}

function PrivacyDocumentIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h8l4 4v14H6z" /><path d="M14 3v4h4M9 12h6M9 16h6" /></svg>;
}
