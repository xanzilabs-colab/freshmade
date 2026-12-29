"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Loader } from "@/components/ui/loader";
import { uploadDriverIdDocument, uploadDriverLicenseDocument } from "@/lib/driver-document-upload";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { BankAccountForm } from "@/components/payout/bank-account-form";
import { DriverAccountSettings } from "@/components/driver/driver-account-settings";
import { publicAppUrl } from "@/lib/public-app-url";

type Status = {
  manuallyOnboarded: boolean;
  complete: boolean;
  checklist: { bank: boolean; idDocument: boolean; driverLicense: boolean; agreements: boolean; selfie: boolean } | null;
  termsUrl?: string;
  privacyUrl?: string;
};
export function DriverOnboarding() {
  const [status, setStatus] = useState<Status | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const [agreedToPrivacy, setAgreedToPrivacy] = useState(false);
  const [selfieConsent, setSelfieConsent] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  async function load() {
    const response = await fetch("/api/driver/onboarding", { cache: "no-store" });
    const body = await response.json() as Status & { error?: string };
    if (!response.ok) throw new Error(body.error ?? "Could not load your onboarding checklist.");
    setStatus(body);
  }

  async function refreshChecklistAfterBankSave() {
    try {
      await load();
      setError("");
    } catch (reason) {
      setError(`Bank details were saved, but the checklist could not refresh. ${reason instanceof Error ? reason.message : ""}`.trim());
    }
  }

  useEffect(() => {
    void load().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load your onboarding checklist."))
      .finally(() => setLoading(false));
    return () => {
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);
  useEffect(() => {
    if (status?.complete) window.location.reload();
  }, [status?.complete]);

  async function uploadId(file?: File) {
    if (!file) return;
    setBusy("id");
    setError("");
    setMessage("");
    try {
      await uploadDriverIdDocument(file);
      await load();
      setMessage("Identity document uploaded.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not upload your ID."); }
    finally { setBusy(""); }
  }

  async function uploadLicense(file?: File) {
    if (!file) return;
    setBusy("license");
    setError("");
    setMessage("");
    try {
      await uploadDriverLicenseDocument(file);
      await load();
      setMessage("Driver’s licence uploaded.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not upload your driver’s licence."); }
    finally { setBusy(""); }
  }

  async function startCamera() {
    setError("");
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("Camera access is not available in this browser.");
      const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: "user" } });
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        setCameraReady(true);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not start your camera.");
    }
  }

  async function acceptAgreements() {
    if (!agreedToTerms || !agreedToPrivacy || !selfieConsent) {
      setError("Review and accept both notices, and consent to capturing the agreement selfie.");
      return;
    }
    const video = videoRef.current;
    if (!video || !cameraReady || !video.videoWidth || !video.videoHeight) {
      setError("Start the camera and wait for the live preview before taking your selfie.");
      return;
    }
    setBusy("agreements");
    setError("");
    setMessage("");
    try {
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Could not prepare the selfie. Please try again.");
      context.drawImage(video, 0, 0);
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((result) => result ? resolve(result) : reject(new Error("Could not capture the selfie.")), "image/jpeg", 0.9);
      });
      const form = new FormData();
      form.set("agreedToTerms", "true");
      form.set("agreedToPrivacy", "true");
      form.set("selfieConsent", "true");
      form.set("selfie", new File([blob], "driver-agreement-selfie.jpg", { type: "image/jpeg" }));
      const response = await fetch("/api/driver/onboarding/agreements", { method: "POST", body: form });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not record your agreement.");
      await load();
      setMessage("Your agreements and selfie were recorded.");
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setCameraReady(false);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not record your agreement."); }
    finally { setBusy(""); }
  }

  async function signOut() {
    const { error: signOutError } = await supabaseBrowser().auth.signOut();
    if (signOutError) {
      setError(signOutError.message);
      return;
    }
    window.location.href = "/driver/login";
  }

  if (loading) return <main className="driver-main"><Loader size={36} label="Loading your driver onboarding checklist…" /></main>;
  if (!status) return <main className="driver-main"><div className="driver-page"><p className="driver-notice" role="alert">{error || "Could not load your onboarding checklist."}</p><button className="driver-account-signout" type="button" onClick={() => void signOut()}>Sign out</button></div></main>;
  if (status.complete) return <main className="driver-main"><Loader size={36} label="Finishing your setup…" /></main>;

  const checklist = status.checklist;
  return <main className="driver-main driver-manual-onboarding">
    <div className="driver-page">
      <p className="driver-eyebrow">Driver compliance checklist</p>
      <h1 className="driver-h1">Finish setting up your account</h1>
      <p className="driver-sub">Complete your payout, identity, and agreement steps. Your driver tools unlock when everything is ready.</p>
      <p className="driver-sub">If you do not have an email and password yet, sign in with a WhatsApp code and add them here or later from Account.</p>
      <DriverAccountSettings />
      <div className="driver-onboarding-list">
        <section className="driver-section driver-card driver-onboarding-step">
          <div className="driver-section-heading"><h2>1. Payout bank details</h2><OnboardingStatus done={Boolean(checklist?.bank)} /></div>
          {checklist?.bank
            ? <p className="driver-sub">Bank details are saved securely. You can update these later with Fetcha support.</p>
            : <BankAccountForm endpoint="/api/driver/bank" title="Add your payout bank details" onSaved={refreshChecklistAfterBankSave} />}
        </section>

        <section className="driver-section driver-card driver-onboarding-step">
          <div className="driver-section-heading"><h2>2. Identity document</h2><OnboardingStatus done={Boolean(checklist?.idDocument)} /></div>
          <p className="driver-sub">Upload a clear photo or PDF of your government-issued ID. It is stored privately and can be accessed by authorized Fetcha reviewers for driver verification.</p>
          {!checklist?.idDocument && <label className="driver-onboarding-upload">Choose ID document<input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" disabled={Boolean(busy)} onChange={(event) => { void uploadId(event.target.files?.[0]); event.currentTarget.value = ""; }} /></label>}
          {busy === "id" && <Loader size={28} label="Uploading identity document…" />}
        </section>

        <section className="driver-section driver-card driver-onboarding-step">
          <div className="driver-section-heading"><h2>3. Driver’s licence</h2><OnboardingStatus done={Boolean(checklist?.driverLicense)} /></div>
          <p className="driver-sub">Upload a clear photo or PDF of your valid driver’s licence. It is stored privately for Fetcha’s driver compliance records.</p>
          {!checklist?.driverLicense && <label className="driver-onboarding-upload">Choose driver’s licence<input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" disabled={Boolean(busy)} onChange={(event) => { void uploadLicense(event.target.files?.[0]); event.currentTarget.value = ""; }} /></label>}
          {busy === "license" && <Loader size={28} label="Uploading driver’s licence…" />}
        </section>

        <section className="driver-section driver-card driver-onboarding-step">
          <div className="driver-section-heading"><h2>4. Agreements and selfie</h2><OnboardingStatus done={Boolean(checklist?.agreements && checklist.selfie)} /></div>
          {checklist?.agreements ? <p className="driver-sub">Your current terms acceptance and selfie are on file.</p> : <>
            <p className="driver-sub">Review the current <Link href={status.termsUrl ?? publicAppUrl("/#/terms")} target="_blank" rel="noreferrer">terms of service</Link> and <Link href={status.privacyUrl ?? publicAppUrl("/#/privacy/riders")} target="_blank" rel="noreferrer">privacy notice</Link> before accepting. A fresh selfie is recorded with your acceptance.</p>
            <label className="driver-onboarding-check"><input type="checkbox" checked={agreedToTerms} disabled={Boolean(busy)} onChange={(event) => setAgreedToTerms(event.target.checked)} />I agree to the current terms of service.</label>
            <label className="driver-onboarding-check"><input type="checkbox" checked={agreedToPrivacy} disabled={Boolean(busy)} onChange={(event) => setAgreedToPrivacy(event.target.checked)} />I have read the driver privacy notice.</label>
            <label className="driver-onboarding-check"><input type="checkbox" checked={selfieConsent} disabled={Boolean(busy)} onChange={(event) => setSelfieConsent(event.target.checked)} />I consent to Fetcha capturing and storing a selfie with this agreement record.</label>
            <button className="driver-button driver-button-secondary" type="button" disabled={Boolean(busy)} onClick={() => void startCamera()}>Start front camera</button>
            <video ref={videoRef} className="driver-onboarding-camera" autoPlay playsInline muted aria-label="Live front camera preview" />
            {cameraReady && <button className="driver-button" type="button" disabled={Boolean(busy)} onClick={() => void acceptAgreements()}>{busy === "agreements" ? "Saving agreements…" : "Capture selfie and accept"}</button>}
          </>}
        </section>
      </div>
      {error && <p className="driver-notice" role="alert">{error}</p>}
      {message && <p className="driver-notice" role="status">{message}</p>}
      <button className="driver-account-signout" type="button" onClick={() => void signOut()}>Sign out</button>
    </div>
  </main>;
}

function OnboardingStatus({ done }: { done: boolean }) {
  return <span className={`driver-onboarding-status ${done ? "is-done" : ""}`}>{done ? "Complete" : "Required"}</span>;
}
