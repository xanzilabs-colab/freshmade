"use client";

import Link from "next/link";
import Image from "next/image";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { whatsappAuthEnabled } from "@/lib/whatsapp-auth";

export function GoogleVendorSignup() {
  const router = useRouter();
  const [fullName, setFullName] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    void supabaseBrowser().auth.getUser().then(({ data, error: userError }) => {
      if (userError) {
        setError("Could not verify the Google session. Sign in again.");
        return;
      }
      const user = data.user;
      if (!user) {
        setError("Sign in with Google before completing vendor registration.");
        return;
      }
      setFullName(String(user.user_metadata.full_name ?? ""));
      setEmail(user.email ?? "");
    }).catch(() => setError("Could not verify the Google session. Sign in again."));
  }, []);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (!sent) {
        const response = await fetch("/api/vendor/auth/signup/request-code", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ phone }),
        });
        const result = await response.json() as { error?: string; message?: string };
        if (!response.ok) throw new Error(result.error ?? "Could not send a verification code.");
        setSent(true);
      } else {
        const response = await fetch("/api/vendor/auth/google-signup/verify-code", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ phone, code, fullName, businessName, email, privacyAccepted }),
        });
        const result = await response.json() as { error?: string; created?: boolean };
        if (!response.ok) throw new Error(result.error ?? "Could not create your vendor account.");
        if (!result.created) throw new Error("Vendor registration did not complete.");
        router.replace("/vendor");
        router.refresh();
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not continue.");
    } finally {
      setBusy(false);
    }
  }

  return <main className="vendor-centered-page grid min-h-screen place-items-center px-4 py-8">
    <section className="card w-full max-w-lg p-6 sm:p-8">
      <Link href="/order" aria-label="Fetcha home"><Image className="fetcha-auth-logo" src="/fetcha-assets/logo-teal.png" alt="Fetcha" width={2314} height={584} /></Link>
      <Link href="/vendor/login" className="text-sm font-bold text-[var(--primary-700)]">{"<"} Vendor sign in</Link>
      <p className="mt-8 text-sm font-bold uppercase tracking-widest text-[var(--primary-700)]">Google account</p>
      <h1 className="mt-2 text-3xl font-black">Finish your vendor signup</h1>
      <p className="mt-2 text-sm text-[var(--text-2)]">Verify your WhatsApp number and add your shop details. Your vendor access is created only after verification.</p>
      {!whatsappAuthEnabled && <p className="fm-snackbar fm-snackbar--info" role="status">WhatsApp verification is disabled in this deployment. Try again later or contact support.</p>}
      <form className="mt-6 space-y-4" onSubmit={(event) => void submit(event)}>
        <label className="block text-sm font-semibold">Your name<input className="field mt-1" required autoComplete="name" minLength={2} maxLength={80} value={fullName} onChange={(event) => setFullName(event.target.value)} /></label>
        <label className="block text-sm font-semibold">Business name<input className="field mt-1" required autoComplete="organization" minLength={2} maxLength={60} value={businessName} onChange={(event) => setBusinessName(event.target.value)} /></label>
        <label className="block text-sm font-semibold">Business email <span className="font-normal text-[var(--muted)]">(optional)</span><input className="field mt-1" type="email" autoComplete="email" maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        <label className="block text-sm font-semibold">WhatsApp number<input className="field mt-1" required readOnly={sent} type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="082 123 4567" /></label>
        {sent && <label className="block text-sm font-semibold">6-digit WhatsApp code<input className="field mt-1 text-center text-xl tracking-[.3em]" required inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} /></label>}
        <label className="vendor-consent"><input type="checkbox" required checked={privacyAccepted} onChange={(event) => setPrivacyAccepted(event.target.checked)} /><span>I agree to the <Link href="/privacy">privacy notice</Link> and understand this verified number will identify my Fetcha vendor and WhatsApp conversations.</span></label>
        {error && <p role="alert" className="fm-snackbar fm-snackbar--error">{error}</p>}
        <button aria-busy={busy} disabled={busy || !whatsappAuthEnabled} className="btn btn-primary w-full">{busy ? "Please wait…" : !whatsappAuthEnabled ? "WhatsApp verification unavailable" : sent ? "Verify and create account" : "Send WhatsApp verification code"}</button>
      </form>
    </section>
  </main>;
}
