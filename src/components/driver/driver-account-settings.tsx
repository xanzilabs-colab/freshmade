"use client";

import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { whatsappAuthEnabled } from "@/lib/whatsapp-auth";

type Identity = { email: string | null; phone: string | null; phoneVerified: boolean };

export function DriverAccountSettings() {
  const [identity, setIdentity] = useState<Identity>({ email: null, phone: null, phoneVerified: false });
  const [newEmail, setNewEmail] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [storeMembership, setStoreMembership] = useState<{
    status: "pending" | "approved";
    storeName: string;
    storeCode: string | null;
  } | null | undefined>(undefined);
  const [storeToggle, setStoreToggle] = useState(false);
  const [storeCode, setStoreCode] = useState("");

  async function loadIdentity() {
    const response = await fetch("/api/driver/account/identity", { cache: "no-store" });
    const body = await response.json() as Identity & { error?: string };
    if (!response.ok) throw new Error(body.error ?? "Could not load your sign-in details.");
    setIdentity(body);
    setNewPhone(body.phone ?? "");
  }

  useEffect(() => {
    void loadIdentity().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load your sign-in details."));
    void fetch("/api/driver/store", { cache: "no-store" })
      .then(async (response) => {
        const body = await response.json() as { membership?: { status: "pending" | "approved"; storeName: string; storeCode: string | null } | null; error?: string };
        if (!response.ok) throw new Error(body.error ?? "Could not load store membership.");
        setStoreMembership(body.membership ?? null);
        setStoreToggle(Boolean(body.membership));
      })
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load store membership."));
  }, []);

  async function changeEmail(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy("email");
    setError("");
    setMessage("");
    try {
      const { error: updateError } = await supabaseBrowser().auth.updateUser({ email: newEmail.trim().toLowerCase() });
      if (updateError) throw updateError;
      setMessage("Check the confirmation email to finish changing your sign-in email.");
      setNewEmail("");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not update your email."); }
    finally { setBusy(""); }
  }

  async function changePassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (password.length < 10) {
      setError("Use a password with at least 10 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("The passwords do not match.");
      return;
    }
    setBusy("password");
    setError("");
    setMessage("");
    try {
      const { error: updateError } = await supabaseBrowser().auth.updateUser({ password });
      if (updateError) throw updateError;
      setPassword("");
      setConfirmPassword("");
      setMessage("Your password was updated.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not update your password."); }
    finally { setBusy(""); }
  }

  async function requestPhoneCode(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy("phone");
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/driver/account/phone/request-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: newPhone }),
      });
      const body = await response.json() as { error?: string; alreadyLinked?: boolean; message?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not send a verification code.");
      if (body.alreadyLinked) {
        setMessage(body.message ?? "This WhatsApp number is already verified.");
        await loadIdentity();
      } else {
        setSent(true);
        setMessage(body.message ?? "A verification code has been sent to your WhatsApp.");
      }
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not send a verification code."); }
    finally { setBusy(""); }
  }

  async function saveStoreMembership(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy("store");
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/driver/store", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: storeMembership ? "leave" : "join", storeCode }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not update store membership.");
      setStoreCode("");
      const refresh = await fetch("/api/driver/store", { cache: "no-store" });
      const refreshed = await refresh.json() as { membership?: { status: "pending" | "approved"; storeName: string; storeCode: string | null } | null };
      setStoreMembership(refreshed.membership ?? null);
      setStoreToggle(Boolean(refreshed.membership));
      setMessage(storeMembership ? "You left the store." : "Join request sent.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update store membership.");
    } finally {
      setBusy("");
    }
  }

  async function verifyPhoneCode(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy("phone");
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/driver/account/phone/verify-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: newPhone, code }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not verify this WhatsApp number.");
      setSent(false);
      setCode("");
      await loadIdentity();
      setMessage("Your WhatsApp number was verified and updated.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not verify this WhatsApp number."); }
    finally { setBusy(""); }
  }

  return <section className="driver-section driver-account-section" aria-labelledby="driver-account-signin-heading">
    <div className="driver-section-heading"><h2 id="driver-account-signin-heading">Sign-in details</h2></div>
    <div className="driver-card driver-account-settings">
      <form className="driver-account-settings-form" onSubmit={(event) => void changeEmail(event)}>
        <h3>Email address</h3>
        <p>Current email: {identity.email ?? "Not set"}</p>
        <label>New email<input className="driver-field" type="email" autoComplete="email" required maxLength={254} value={newEmail} onChange={(event) => setNewEmail(event.target.value)} /></label>
        <button className="driver-button" type="submit" disabled={Boolean(busy)}>{busy === "email" ? "Saving…" : "Change email"}</button>
      </form>

      <form id="driver-whatsapp-number" className="driver-account-settings-form" onSubmit={(event) => void (sent ? verifyPhoneCode(event) : requestPhoneCode(event))}>
        <h3>WhatsApp number</h3>
        <p>Current number: {identity.phone ?? "Not linked"}{identity.phoneVerified ? " · verified" : " · unverified"}</p>
        <label>WhatsApp number<input className="driver-field" required type="tel" inputMode="tel" autoComplete="tel" maxLength={30} value={newPhone} onChange={(event) => setNewPhone(event.target.value)} /></label>
        {sent && <label>6-digit verification code<input className="driver-field" required inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} /></label>}
        <button className="driver-button" type="submit" disabled={Boolean(busy) || !whatsappAuthEnabled}>{busy === "phone" ? "Please wait…" : sent ? "Verify WhatsApp number" : "Send verification code"}</button>
        {!whatsappAuthEnabled && <p className="driver-sub">WhatsApp verification is unavailable in this deployment.</p>}
      </form>

      <form className="driver-account-settings-form" onSubmit={(event) => void saveStoreMembership(event)}>
        <h3>Work for a store</h3>
        <label className="flex items-center justify-between gap-3">
          <span>Join a store</span>
          <input type="checkbox" checked={storeToggle} onChange={(event) => setStoreToggle(event.target.checked)} />
        </label>
        {storeMembership ? <p>
          Store: <strong>{storeMembership.storeName}</strong><br />
          Status: <strong>{storeMembership.status === "approved" ? "Approved" : "Pending"}</strong>
        </p> : storeToggle ? <label>Store ID
          <input className="driver-field" required minLength={3} maxLength={20} value={storeCode} onChange={(event) => setStoreCode(event.target.value.toUpperCase())} placeholder="FX-..." />
        </label> : null}
        <button className="driver-button" type="submit" disabled={Boolean(busy) || (!storeMembership && (!storeToggle || !storeCode.trim()))}>
          {busy === "store" ? "Saving…" : storeMembership ? "Leave store" : "Save"}
        </button>
      </form>

      <form className="driver-account-settings-form" onSubmit={(event) => void changePassword(event)}>
        <h3>Password</h3>
        <label>New password<input className="driver-field" type="password" autoComplete="new-password" required minLength={10} value={password} onChange={(event) => setPassword(event.target.value)} /></label>
        <label>Confirm new password<input className="driver-field" type="password" autoComplete="new-password" required minLength={10} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} /></label>
        <button className="driver-button driver-button-secondary" type="submit" disabled={Boolean(busy)}>{busy === "password" ? "Saving…" : "Update password"}</button>
      </form>
      {error && <p className="driver-notice" role="alert">{error}</p>}
      {message && <p className="driver-notice" role="status">{message}</p>}
    </div>
  </section>;
}
