"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { whatsappAuthEnabled } from "@/lib/whatsapp-auth";

export function DriverGoogleApplication() {
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [vehicleType, setVehicleType] = useState<"car" | "motorcycle" | "bike">("car");
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [sent, setSent] = useState(false);
  const [whatsappUrl, setWhatsappUrl] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [wasRejected, setWasRejected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function loadApplication() {
      try {
        const response = await fetch("/api/driver/apply", { cache: "no-store" });
        const result = await response.json() as { status?: string; fullName?: string; email?: string; error?: string };
        if (!response.ok) {
          throw new Error(response.status === 401
            ? "Your Google session has expired. Return to Driver sign in and choose Google again."
            : result.error ?? "Could not load your application status.");
        }
        if (!active) return;
        setFullName(result.fullName ?? "");
        setEmail(result.email ?? "");
        if (result.status === "pending") setSubmitted(true);
        if (result.status === "rejected") setWasRejected(true);
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : "Could not load your application. Try again.");
      }
    }
    void loadApplication();
    return () => { active = false; };
  }, []);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (!sent) {
        const response = await fetch("/api/driver/apply/request-code", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ phone }),
        });
        const result = await response.json() as { error?: string; code?: string; whatsappUrl?: string };
        if (!response.ok) {
          if (result.code === "whatsapp_window_closed" && result.whatsappUrl) {
            setWhatsappUrl(result.whatsappUrl);
            setError("The 24-hour WhatsApp window is closed. Message Fetcha, then return and request a new code.");
            return;
          }
          throw new Error(result.error ?? "Could not send a verification code.");
        }
        setWhatsappUrl("");
        setSent(true);
      } else {
        const response = await fetch("/api/driver/apply", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ fullName, phone, code, vehicleType, consentAccepted }),
        });
        const result = await response.json() as { error?: string; status?: string };
        if (!response.ok) throw new Error(result.error ?? "Could not submit your application.");
        if (result.status !== "pending") throw new Error("Your application did not reach the review queue.");
        setSubmitted(true);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not continue.");
    } finally {
      setBusy(false);
    }
  }

  return <main className="driver-login-page">
    <section className="driver-login-card mx-auto w-full max-w-lg">
      <Link href="/driver/login" className="driver-login-home">{"<"} Driver sign in</Link>
      {submitted ? <>
        <p className="driver-login-kicker mt-8">Application received</p>
        <h1 className="driver-login-title">We’ll review your details</h1>
        <p className="driver-login-description">Your driver access stays locked until an administrator reviews and approves your application. We’ll use the verified WhatsApp number you provided if we need to contact you.</p>
        <Link href="/driver/login" className="driver-button mt-6 block text-center">Back to driver sign in</Link>
      </> : <>
        <h1 className="driver-login-title">Apply to deliver with Fetcha</h1>
        <p className="driver-login-description">Verify your WhatsApp number and choose your vehicle. Admin approval is required before driver tools are enabled.</p>
        {!whatsappAuthEnabled && <p className="fm-snackbar fm-snackbar--info" role="status">WhatsApp verification is disabled in this deployment. Try again later or contact support.</p>}
        {wasRejected && <p className="fm-snackbar fm-snackbar--error">Your previous application was not approved. You can update your details and apply again.</p>}
        <form className="driver-login-form mt-6" onSubmit={(event) => void submit(event)}>
          <label>Your name<input className="driver-field" required autoComplete="name" minLength={2} maxLength={80} value={fullName} onChange={(event) => setFullName(event.target.value)} /></label>
          <label>Google email<input className="driver-field" type="email" readOnly value={email} /></label>
          <label>WhatsApp number<input className="driver-field" required readOnly={sent} type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="082 123 4567" /></label>
          {sent && <label>6-digit WhatsApp code<input className="driver-field text-center text-xl tracking-[.3em]" required inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} /></label>}
          <label>Vehicle type<select className="driver-field" value={vehicleType} onChange={(event) => setVehicleType(event.target.value === "motorcycle" || event.target.value === "bike" ? event.target.value : "car")}><option value="car">Car</option><option value="motorcycle">Motorbike / Motorcycle</option><option value="bike">Bicycle</option></select></label>
          <label className="flex items-start gap-3 text-sm"><input className="driver-consent-checkbox" type="checkbox" required checked={consentAccepted} onChange={(event) => setConsentAccepted(event.target.checked)} /><span>I agree to the privacy notice and consent to Fetcha reviewing these details for driver onboarding.</span></label>
          {error && <p role="alert" className="fm-snackbar fm-snackbar--error">{error}</p>}
          {whatsappUrl && <a className="driver-button" href={whatsappUrl} target="_blank" rel="noopener noreferrer">Open WhatsApp</a>}
          <button aria-busy={busy} disabled={busy || !whatsappAuthEnabled} className="driver-button">{busy ? "Please wait…" : !whatsappAuthEnabled ? "WhatsApp verification unavailable" : sent ? "Submit driver application" : "Send WhatsApp verification code"}</button>
        </form>
      </>}
    </section>
  </main>;
}
