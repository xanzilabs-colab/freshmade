"use client";

import { useEffect, useState } from "react";
import { PushSubscribe } from "./push-subscribe";

const dismissedKey = "freshamade-permission-prompt-dismissed";

export function CustomerPermissionPrompt() {
  const [visible, setVisible] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locationMessage, setLocationMessage] = useState("");

  useEffect(() => {
    try {
      if (localStorage.getItem(dismissedKey) !== "1") setVisible(true);
    } catch {
      setVisible(true);
    }
  }, []);

  function dismiss() {
    try { localStorage.setItem(dismissedKey, "1"); } catch { /* The prompt can still be dismissed for this visit. */ }
    setVisible(false);
  }

  function useLocation() {
    setLocationMessage("");
    if (!navigator.geolocation) {
      setLocationMessage("Location is not available in this browser.");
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
      },
      () => {
        setLocationMessage("Location access was not granted. You can still add an address in your account.");
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  }

  if (!visible) return null;
  return <div className="cm-permission-backdrop">
    <section className="cm-permission-sheet" role="dialog" aria-modal="true" aria-labelledby="cm-permission-title">
      <button className="cm-permission-close" type="button" onClick={dismiss} aria-label="Close location and notification setup">×</button>
      <p className="cm-eyebrow">WELCOME TO FRESHMADE</p>
      <h2 id="cm-permission-title">Make delivery easier</h2>
      <p className="cm-permission-intro">Choose what to enable. We only ask for access after you tap a button.</p>
      <div className="cm-permission-location">
        <div><strong>Find shops near you</strong><p>Use your location to show nearby food and estimate delivery.</p></div>
        <button className="cm-button cm-button--small" type="button" onClick={useLocation} disabled={locating}>{locating ? "Finding you..." : "Use my location"}</button>
        {locationMessage && <p className="cm-settings-note" role="status">{locationMessage}</p>}
      </div>
      <PushSubscribe embedded />
      <button className="cm-link-button cm-permission-done" type="button" onClick={dismiss}>Continue to FreshMade</button>
    </section>
  </div>;
}
