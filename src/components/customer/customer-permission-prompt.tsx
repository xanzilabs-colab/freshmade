"use client";

import { useEffect, useState } from "react";
import { PushSubscribe } from "./push-subscribe";

const dismissedKey = "freshamade-permission-prompt-dismissed";
type PermissionStep = "location" | "notifications";

export function CustomerPermissionPrompt() {
  const [step, setStep] = useState<PermissionStep | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationMessage, setLocationMessage] = useState("");

  useEffect(() => {
    try {
      if (localStorage.getItem(dismissedKey) !== "1") setStep("location");
    } catch {
      setStep("location");
    }
  }, []);

  function finish() {
    try { localStorage.setItem(dismissedKey, "1"); } catch { /* The prompt can still be dismissed for this visit. */ }
    setStep(null);
  }

  function useLocation() {
    setLocationMessage("");
    if (!navigator.geolocation) {
      setLocationMessage("Location is not available in this browser.");
      setStep("notifications");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const detail = { lat: coords.latitude, lng: coords.longitude, label: "Near you" };
        try { localStorage.setItem("freshamade-location", JSON.stringify(detail)); } catch { /* Location can still be used for this visit. */ }
        window.dispatchEvent(new CustomEvent("freshmade:location-updated", { detail }));
        setLocationMessage("Your delivery area has been updated.");
        setLocating(false);
        setStep("notifications");
      },
      () => {
        setLocationMessage("Location access was not granted. You can add an address from the delivery address menu.");
        setLocating(false);
        setStep("notifications");
      },
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  }

  if (!step) return null;
  return <div className="cm-permission-backdrop">
    <section className="cm-permission-sheet" role="dialog" aria-modal="true" aria-labelledby="cm-permission-title">
      <div className="cm-permission-grab" aria-hidden />
      {step === "location" ? <>
        <span className="cm-permission-icon" aria-hidden><PermissionLocationIcon /></span>
        <h2 id="cm-permission-title">Use your location?</h2>
        <p className="cm-permission-intro">FreshMade uses your location to show shops that deliver to you and help your rider find your door.</p>
        <button className="cm-button cm-permission-primary" type="button" onClick={useLocation} disabled={locating}>{locating ? "Finding you..." : "Allow location"}</button>
        <button className="cm-button cm-button--secondary cm-permission-secondary" type="button" onClick={() => setStep("notifications")}>Not now</button>
      </> : <>
        <span className="cm-permission-icon" aria-hidden><PermissionBellIcon /></span>
        <h2 id="cm-permission-title">Get updates on your order</h2>
        <p className="cm-permission-intro">Know when your food is being prepared, when your rider is on the way and when they arrive with your drop-off PIN.</p>
        {locationMessage && <p className="cm-permission-status" role="status">{locationMessage}</p>}
        <PushSubscribe embedded onEnabled={finish} />
        <button className="cm-button cm-button--secondary cm-permission-secondary" type="button" onClick={finish}>Not now</button>
      </>}
    </section>
  </div>;
}

function PermissionLocationIcon() {
  return <svg viewBox="0 0 24 24"><path d="M12 22s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12z" /><circle cx="12" cy="10" r="2.5" /></svg>;
}

function PermissionBellIcon() {
  return <svg viewBox="0 0 24 24"><path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4l2-2z" /><path d="M10 21h4" /></svg>;
}
