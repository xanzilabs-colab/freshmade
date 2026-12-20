"use client";

import { useEffect, useState } from "react";
import { whatsappAuthEnabled } from "@/lib/whatsapp-auth";

export function VendorWhatsAppSettings() {
  const [phone, setPhone] = useState("");
  const [linkedPhone, setLinkedPhone] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [verified, setVerified] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [whatsappUrl, setWhatsappUrl] = useState("");

  useEffect(() => {
    let active = true;
    void fetch("/api/vendor/auth/whatsapp")
      .then(async (response) => {
        const result = await response.json() as { phone?: string | null; verified?: boolean; error?: string };
        if (!response.ok) throw new Error(result.error ?? "Could not load WhatsApp settings.");
        if (!active) return;
        const currentPhone = result.phone ?? "";
        setPhone(currentPhone);
        setLinkedPhone(currentPhone || null);
        setVerified(Boolean(result.verified));
      })
      .catch((reason) => {
        if (active) setError(reason instanceof Error ? reason.message : "Could not load WhatsApp settings.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(sent ? "/api/vendor/auth/whatsapp/verify" : "/api/vendor/auth/whatsapp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sent ? { phone, code } : { phone }),
      });
      const result = await response.json() as { error?: string; code?: string; whatsappUrl?: string; sent?: boolean; verified?: boolean; phone?: string };
      if (!response.ok) {
        if (result.code === "whatsapp_window_closed" && result.whatsappUrl) {
          setWhatsappUrl(result.whatsappUrl);
          setNotice("The 24-hour WhatsApp window is closed. Message Fetcha, then return and request a new code.");
          return;
        }
        throw new Error(result.error ?? "Could not update WhatsApp sign-in.");
      }
      setWhatsappUrl("");
      if (result.verified) {
        setPhone(result.phone ?? phone);
        setLinkedPhone(result.phone ?? phone);
        setVerified(true);
        setSent(false);
        setCode("");
        setNotice("WhatsApp is verified and linked to your shop.");
      } else if (result.sent) {
        setSent(true);
        setNotice("A verification code is on its way.");
      } else {
        setVerified(true);
        setNotice("This WhatsApp number is already verified for your shop.");
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update WhatsApp sign-in.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="card mt-4 p-5">
    <h2 className="font-bold">WhatsApp sign-in</h2>
    <p className="mt-1 text-sm text-[var(--text-2)]">{verified
      ? "Your verified WhatsApp number can be used to sign in and receive shop notifications."
      : "Link a WhatsApp number to sign in and receive shop notifications. WhatsApp is optional."}</p>
    <p className="mt-2 text-xs text-[var(--muted)]">Verification codes are sent during WhatsApp’s 24-hour conversation window. If it has closed, message Fetcha on WhatsApp first, then request your code again.</p>
    {verified && linkedPhone
      ? <p className="mt-4 rounded-xl bg-[var(--primary-50)] p-3 text-sm font-semibold text-[var(--primary-800)]">Verified: {linkedPhone}</p>
      : <form className="mt-4 space-y-3" onSubmit={(event) => void submit(event)}>
        <label className="block text-sm font-semibold">WhatsApp number
          <input className="field mt-1" required readOnly={sent || Boolean(linkedPhone)} type="tel" inputMode="tel" autoComplete="tel" placeholder="082 123 4567" value={phone} onChange={(event) => setPhone(event.target.value)} />
        </label>
        {sent && <label className="block text-sm font-semibold">6-digit verification code
          <input className="field mt-1 text-center text-xl tracking-[.3em]" required inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} />
        </label>}
        {error && <p role="alert" className="text-sm text-[var(--danger)]">{error}</p>}
        {notice && <p role="status" className="text-sm text-[var(--primary-700)]">{notice}</p>}
        {whatsappUrl && <a className="btn btn-secondary" href={whatsappUrl} target="_blank" rel="noopener noreferrer">Open WhatsApp</a>}
        {!whatsappAuthEnabled && <p role="status" className="text-sm text-[var(--muted)]">WhatsApp verification is unavailable in this deployment.</p>}
        <button type="submit" className="btn btn-primary" aria-busy={busy} disabled={loading || busy || !whatsappAuthEnabled || (!sent && !phone.trim())}>
          {busy ? "Please wait…" : sent ? "Verify WhatsApp number" : linkedPhone ? "Verify linked number" : "Send verification code"}
        </button>
      </form>}
    {verified && error && <p role="alert" className="mt-3 text-sm text-[var(--danger)]">{error}</p>}
  </section>;
}
