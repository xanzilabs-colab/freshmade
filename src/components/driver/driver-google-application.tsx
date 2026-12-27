"use client";

import Link from "next/link";
import Image from "next/image";
import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { whatsappAuthEnabled } from "@/lib/whatsapp-auth";

export function DriverGoogleApplication() {
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [vehicleType, setVehicleType] = useState<"car" | "bike">("car");
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [sent, setSent] = useState(false);
  const [whatsappUrl, setWhatsappUrl] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [wasRejected, setWasRejected] = useState(false);
  const [accountLoading, setAccountLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function loadAccount() {
      try {
        const { data, error: userError } = await supabaseBrowser().auth.getUser();
        if (userError) throw new Error("Could not verify the Google session. Sign in again.");
        if (!data.user) throw new Error("Sign in with Google before applying.");
        const response = await fetch("/api/driver/apply", { cache: "no-store" });
        const result = await response.json() as { status?: string; error?: string };
        if (!response.ok) throw new Error(result.error ?? "Could not load your application status.");
        if (!active) return;
        setFullName(String(data.user.user_metadata.full_name ?? ""));
        setEmail(data.user.email ?? "");
        if (result.status === "pending") setSubmitted(true);
        if (result.status === "rejected") setWasRejected(true);
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : "Could not verify the Google session.");
      } finally {
        if (active) setAccountLoading(false);
      }
    }
    void loadAccount();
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

  return <main className="driver-application-page">
    <div className="driver-application-wrap">
      <header className="driver-application-top">
        <Link href="/driver/login" className="driver-application-back">← <span>Driver sign in</span></Link>
        <Link href="/driver/login" className="driver-application-brand" aria-label="Fetcha Driver">
          <Image src="/fetcha-assets/logo-primary.png" alt="Fetcha" width={2314} height={584} priority />
          <span>DRIVER</span>
        </Link>
      </header>
      <div className="driver-application-layout">
        <aside className="driver-application-intro">
          <p className="driver-application-eyebrow">DRIVER APPLICATION</p>
          <h1>Get moving.<br /><span>Earn on your terms.</span></h1>
          <p className="driver-application-intro-copy">A clear, simple application. Verify your WhatsApp number, tell us how you deliver, and our team will review your details.</p>
          <ol className="driver-application-steps">
            <li className={sent ? "is-complete" : "is-current"}><span>01</span><div><strong>Share your details</strong><small>Add your name and contact number.</small></div></li>
            <li className={sent ? "is-current" : ""}><span>02</span><div><strong>Verify and submit</strong><small>Confirm your number and vehicle.</small></div></li>
            <li><span>03</span><div><strong>Application review</strong><small>We’ll let you know when it’s reviewed.</small></div></li>
          </ol>
        </aside>
        <section className="driver-application-card" aria-labelledby="driver-application-title">
          {submitted ? <div className="driver-application-success">
            <span className="driver-application-success-icon" aria-hidden="true">✓</span>
            <p className="driver-application-eyebrow">APPLICATION RECEIVED</p>
            <h2 id="driver-application-title">Thanks, {fullName.trim().split(/\s+/)[0] || "you"}.</h2>
            <p>Your application is in review. Driver access is enabled after approval. We’ll contact you on your verified WhatsApp number if we need anything else.</p>
            <Link href="/driver/login" className="driver-button">Back to driver sign in</Link>
          </div> : <>
            <div className="driver-application-card-heading">
              <span className="driver-application-step-label">STEP {sent ? "2" : "1"} OF 2</span>
              <h2 id="driver-application-title">{sent ? "Verify and finish" : "Your driver application"}</h2>
              <p>{sent ? "Enter the code we sent to WhatsApp, then submit your details for review." : "Start with your details. We’ll verify your WhatsApp number before you submit."}</p>
              <div className="driver-application-progress" aria-label={`Step ${sent ? 2 : 1} of 2`}>
                <span className={sent ? "is-complete" : "is-current"} />
                <span className={sent ? "is-current" : ""} />
              </div>
            </div>
            {!whatsappAuthEnabled && <p className="driver-application-notice" role="status">WhatsApp verification is unavailable right now. Please try again later or contact support.</p>}
            {wasRejected && <p className="driver-application-notice is-error">Your previous application wasn’t approved. Update your details and apply again.</p>}
            {accountLoading ? <div className="driver-application-loading" role="status">Loading your Google account…</div> : error && !email ? <p role="alert" className="driver-application-notice is-error">{error}</p> : <form className="driver-application-form" onSubmit={(event) => void submit(event)}>
              <div className="driver-application-fields">
                <label className="driver-application-field">Your name
                  <input className="driver-field" required autoComplete="name" minLength={2} maxLength={80} value={fullName} onChange={(event) => setFullName(event.target.value)} />
                </label>
                <label className="driver-application-field">Google email
                  <input className="driver-field is-readonly" type="email" readOnly value={email} />
                  <small>Linked to your Google account</small>
                </label>
                <label className="driver-application-field">WhatsApp number
                  <input className="driver-field" required readOnly={sent} type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="082 123 4567" />
                </label>
                {sent && <label className="driver-application-field">6-digit verification code
                  <input className="driver-field driver-application-code" required inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} />
                  <button type="button" className="driver-application-text-button" disabled={busy} onClick={() => { setSent(false); setCode(""); setWhatsappUrl(""); }}>Use a different number</button>
                </label>}
                <fieldset className="driver-application-vehicle">
                  <legend>How will you deliver?</legend>
                  <label className={vehicleType === "car" ? "is-selected" : ""}>
                    <input type="radio" name="vehicleType" value="car" checked={vehicleType === "car"} onChange={() => setVehicleType("car")} />
                    <span className="driver-application-vehicle-icon" aria-hidden="true">Car</span>
                    <span><strong>Car</strong><small>Deliver by car</small></span>
                  </label>
                  <label className={vehicleType === "bike" ? "is-selected" : ""}>
                    <input type="radio" name="vehicleType" value="bike" checked={vehicleType === "bike"} onChange={() => setVehicleType("bike")} />
                    <span className="driver-application-vehicle-icon" aria-hidden="true">Bike</span>
                    <span><strong>Motorbike</strong><small>Deliver by motorbike</small></span>
                  </label>
                </fieldset>
              </div>
              <label className="driver-application-consent">
                <input type="checkbox" required checked={consentAccepted} onChange={(event) => setConsentAccepted(event.target.checked)} />
                <span>I agree to the <Link href="/privacy">privacy notice</Link> and consent to Fetcha reviewing these details for driver onboarding.</span>
              </label>
              {error && <p role="alert" className="driver-application-notice is-error">{error}</p>}
              {whatsappUrl && <a className="driver-application-whatsapp-link" href={whatsappUrl} target="_blank" rel="noopener noreferrer">Open WhatsApp to message Fetcha</a>}
              <button aria-busy={busy} disabled={busy || accountLoading || !whatsappAuthEnabled} className="driver-button driver-application-submit">{busy ? "Please wait…" : !whatsappAuthEnabled ? "Verification unavailable" : sent ? "Submit application" : "Send WhatsApp code"}</button>
              <p className="driver-application-privacy">Your details are only used to verify and review your driver application.</p>
            </form>}
          </>}
        </section>
      </div>
    </div>
  </main>;
}
