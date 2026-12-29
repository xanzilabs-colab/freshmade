"use client";

import { useState } from "react";
import { ensureCustomerSession } from "@/lib/customer-session";
import { CustomerHeader } from "./customer-header";
import { AccountBack, Icon, NavRow, Sheet, Switch } from "./account-ui";
import { publicAppUrl } from "@/lib/public-app-url";

function ToggleRow({ label, description, checked, onChange }: { label: string; description: string; checked: boolean; onChange: () => void }) {
  return <div className="ar-row">
    <span className="ar-tx"><b>{label}</b><small>{description}</small></span>
    <Switch checked={checked} label={label} onChange={onChange} />
  </div>;
}

export function AccountPrivacy() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [cameraPhotos, setCameraPhotos] = useState(true);
  const [personalisedOffers, setPersonalisedOffers] = useState(false);
  const [usageAnalytics, setUsageAnalytics] = useState(true);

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

  return <div className="customer-app ar">
    <CustomerHeader />
    <main className="ar-page">
      <AccountBack />
      <h1>Privacy and data</h1>
      <p className="ar-sub">You are in control of what Fetcha knows and keeps.</p>

      <h2>Permissions</h2>
      <div className="ar-grp">
        <ToggleRow label="Camera and photos" description="Attach photos to help requests" checked={cameraPhotos} onChange={() => setCameraPhotos((value) => !value)} />
      </div>

      <h2>Personalisation</h2>
      <div className="ar-grp">
        <ToggleRow label="Personalised offers" description="Use my orders to suggest shops" checked={personalisedOffers} onChange={() => setPersonalisedOffers((value) => !value)} />
        <ToggleRow label="Usage analytics" description="Help us fix bugs and improve Fetcha" checked={usageAnalytics} onChange={() => setUsageAnalytics((value) => !value)} />
      </div>

      <h2>Your data</h2>
      <div className="ar-grp">
        <a className="ar-row" href="/api/account/export">
          <span className="ar-ic"><Icon name="down" size={19} /></span>
          <span className="ar-tx"><b>Download my data</b><small>Orders, addresses and profile</small></span>
          <span className="ar-ch"><Icon name="chev" size={18} /></span>
        </a>
        <NavRow href={publicAppUrl("/#/privacy/customers")} icon="file" title="Privacy policy" sub="How we use your information" />
        <NavRow href={publicAppUrl("/#/terms")} icon="file" title="Terms of service" />
      </div>

      <h2>Danger zone</h2>
      <button type="button" className="ar-btn red full" aria-busy={busy} disabled={busy} onClick={() => setConfirmOpen(true)}><Icon name="trash" size={18} /> Delete my account</button>
      <p className="ar-sub" style={{ fontSize: 13, textAlign: "center", marginTop: 10 }}>Deleting removes your profile, addresses and wallet balance after 30 days.</p>
      {message && <p className="ar-msg ok" role="status">{message}</p>}
      {error && !confirmOpen && <p className="ar-msg err" role="alert">{error}</p>}
    </main>

    <Sheet open={confirmOpen} onClose={() => { if (!busy) setConfirmOpen(false); }} label="Delete your account">
      <h3>Delete your account?</h3>
      <p className="ar-sub">Your profile, addresses and any wallet balance will be removed after 30 days. This cannot be undone.</p>
      {error && <p className="ar-msg err" role="alert">{error}</p>}
      <button type="button" className="ar-btn red full" style={{ marginTop: 16 }} aria-busy={busy} disabled={busy} onClick={() => void requestDeletion()}>{busy ? "Submitting request…" : "Yes, request deletion"}</button>
      <button type="button" className="ar-btn soft full" style={{ marginTop: 8 }} disabled={busy} onClick={() => setConfirmOpen(false)}>Keep my account</button>
    </Sheet>
  </div>;
}
