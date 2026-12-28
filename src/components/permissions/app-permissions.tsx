"use client";

import { useCallback, useEffect, useState } from "react";
import { PushSubscribe } from "@/components/customer/push-subscribe";
import { Capacitor } from "@capacitor/core";
import { Geolocation } from "@capacitor/geolocation";
import { useAccurateLocation } from "@/hooks/useAccurateLocation";
import { nativePushTokenKey } from "@/components/customer/native-push-subscribe";
import { getNativeFirebaseMessagingStatus, nativeFirebaseMessagingSetupMessage } from "@/lib/native-push-capabilities";

type AppRole = "customer" | "vendor" | "driver" | "admin";
type LocationState = "checking" | "granted" | "prompt" | "denied" | "unsupported";

async function locationState(): Promise<LocationState> {
  if (Capacitor.isNativePlatform()) {
    try {
      const permission = await Geolocation.checkPermissions();
      return permission.location === "granted" ? "granted" : permission.location === "denied" ? "denied" : "prompt";
    } catch {
      return "prompt";
    }
  }
  if (!("geolocation" in navigator)) return Promise.resolve(window.isSecureContext ? "unsupported" : "prompt");
  if (!navigator.permissions?.query) return Promise.resolve("prompt");
  return navigator.permissions.query({ name: "geolocation" })
    .then((permission) => permission.state)
    .catch(() => "prompt");
}

export function LocationPermissionSettings({ app, embedded = false, onGranted }: { app: AppRole; embedded?: boolean; onGranted?: () => void }) {
  const { locate } = useAccurateLocation();
  const [state, setState] = useState<LocationState>("checking");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [messageKind, setMessageKind] = useState<"error" | "success" | "info">("info");

  const refresh = useCallback(() => {
    void locationState().then(setState);
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  async function requestLocation() {
    setMessage("");
    setMessageKind("info");
    if (state === "denied") {
      setMessageKind("error");
      setMessage("Location is blocked. Allow it in your device settings.");
      return;
    }
    setBusy(true);
    try {
      const current = await locate();
      if (app === "customer") {
        const detail = { lat: current.lat, lng: current.lng, accuracy: current.accuracy, label: "Near you", isCurrentLocation: true };
        try {
          localStorage.setItem("freshamade-location", JSON.stringify(detail));
        } catch {
          setMessageKind("error");
          setMessage("Location was allowed, but this browser could not save it.");
          refresh();
          return;
        }
        window.dispatchEvent(new CustomEvent("freshmade:location-updated", { detail }));
      }
      setState("granted");
      setMessageKind("success");
      setMessage(app === "driver" ? "Location is allowed. Turn on duty to share your live location." : "Location access is enabled on this device.");
      onGranted?.();
    } catch (reason) {
      if (reason instanceof Error && reason.message.toLowerCase().includes("permission")) setState("denied");
      setMessageKind("error");
      setMessage(reason instanceof Error ? reason.message : "Could not read your location.");
    } finally {
      setBusy(false);
    }
  }

  const title = app === "driver" ? "Location sharing" : app === "vendor" ? "Shop location" : "Location access";
  const description = app === "driver"
    ? "Share your location while on duty."
    : app === "vendor"
      ? "Set or confirm your shop location."
      : app === "admin"
        ? "Use location for admin tools."
        : "Find nearby shops and set delivery locations.";
  const visibleMessage = message || (state === "denied" ? "Location is blocked. Allow it in your device settings." : "");
  const visibleMessageKind = state === "denied" && !message ? "error" : messageKind;
  const actionLabel = busy || state === "checking"
    ? "Checking…"
    : state === "granted"
      ? "Update"
      : state === "denied"
        ? "Blocked"
        : state === "unsupported"
          ? "Unavailable"
          : "Allow";

  return (
    <section className={`cm-location-settings${embedded ? " cm-location-settings--embedded" : ""}`}>
      <span className="cm-location-settings-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none">
          <path d="M19 10.1c0 5.2-7 11.4-7 11.4S5 15.3 5 10.1a7 7 0 1 1 14 0Z" />
          <circle cx="12" cy="10" r="2.3" />
        </svg>
      </span>
      <div className="cm-location-settings-copy">
        <strong>{title}</strong>
        <p>{state === "unsupported" ? "Location is not available in this browser." : description}</p>
      </div>
      <button
        type="button"
        className="cm-location-settings-action"
        aria-label={busy || state === "checking" ? "Checking location" : state === "granted" ? "Update current location" : state === "denied" ? "Location is blocked" : state === "unsupported" ? "Location unavailable" : "Allow location"}
        aria-busy={busy}
        disabled={busy || state === "checking" || state === "denied" || state === "unsupported"}
        onClick={requestLocation}
      >
        {actionLabel}
      </button>
      {visibleMessage && (
        <p className={`cm-location-settings-message cm-location-settings-message--${visibleMessageKind}`} role={visibleMessageKind === "error" ? "alert" : "status"}>
          {visibleMessage}
        </p>
      )}
    </section>
  );
}

export function AppPermissionPrompt({ app }: { app: AppRole }) {
  const [open, setOpen] = useState(false);
  const [locationGranted, setLocationGranted] = useState(false);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushSupported, setPushSupported] = useState(false);
  const [locationSupported, setLocationSupported] = useState(false);
  const [nativePushSetupMessage, setNativePushSetupMessage] = useState("");
  const dismissedKey = `freshamade-permission-prompt-dismissed:${app}`;

  const wasDismissed = useCallback(() => {
    try {
      return sessionStorage.getItem(dismissedKey) === "1";
    } catch {
      return false;
    }
  }, [dismissedKey]);

  const checkPermissions = useCallback(async () => {
    if (typeof window === "undefined") return;
    const location = await locationState();
    setLocationSupported(location !== "unsupported");
    setLocationGranted(location === "granted");
    if (Capacitor.isNativePlatform()) {
      const firebaseStatus = await getNativeFirebaseMessagingStatus();
      const response = await fetch("/api/push/subscribe", { cache: "no-store" });
      if (!response.ok) throw new Error("Could not check native notification settings.");
      const settings = await response.json() as { nativePushConfigured?: boolean };
      const appFirebaseConfigured = firebaseStatus === "configured";
      const supported = appFirebaseConfigured && settings.nativePushConfigured === true;
      setPushSupported(supported);
      setNativePushSetupMessage(!appFirebaseConfigured
        ? nativeFirebaseMessagingSetupMessage(firebaseStatus)
        : settings.nativePushConfigured
          ? ""
          : "Fetcha’s server-side Firebase credentials are not configured yet, so push delivery cannot be enabled.");
      const enabled = supported && Boolean(localStorage.getItem(nativePushTokenKey()));
      setPushEnabled(enabled);
      return { locationNeedsPermission: location !== "granted" && location !== "unsupported", pushNeedsSetup: supported && !enabled };
    }
    const settingsResponse = await fetch("/api/push/subscribe", { cache: "no-store" });
    if (!settingsResponse.ok) throw new Error("Could not check web notification settings.");
    const settings = await settingsResponse.json() as { configured?: boolean; webFcmConfigured?: boolean };
    const usesFirebaseWebPush = app !== "vendor" && app !== "driver" && Boolean(process.env.NEXT_PUBLIC_FIREBASE_CONFIG);
    const configured = usesFirebaseWebPush ? settings.webFcmConfigured === true : settings.configured === true;
    const supported = configured && "serviceWorker" in navigator && "Notification" in window
      && (usesFirebaseWebPush || "PushManager" in window);
    setPushSupported(supported);
    let enabled = false;
    if (supported && Notification.permission === "granted") {
      if (usesFirebaseWebPush) {
        const tokenResponse = await fetch("/api/push/token", { cache: "no-store" });
        if (tokenResponse.ok) enabled = (await tokenResponse.json() as { enabled?: boolean }).enabled === true;
      } else {
        const registration = await navigator.serviceWorker.getRegistration().catch(() => undefined);
        const subscription = registration ? await registration.pushManager.getSubscription().catch(() => null) : null;
        enabled = Boolean(subscription);
      }
    }
    setPushEnabled(enabled);
    return {
      locationNeedsPermission: location !== "granted" && location !== "unsupported",
      pushNeedsSetup: supported && Notification.permission !== "denied" && !enabled,
    };
  }, [app]);

  useEffect(() => {
    let active = true;
    if (wasDismissed()) return;
    void checkPermissions().then((needs) => {
      if (active && needs && (needs.locationNeedsPermission || needs.pushNeedsSetup)) setOpen(true);
    });
    return () => { active = false; };
  }, [checkPermissions, wasDismissed]);

  const finishIfEnabled = useCallback(() => {
    void checkPermissions().then((needs) => {
      if (needs && !needs.locationNeedsPermission && !needs.pushNeedsSetup) setOpen(false);
    });
  }, [checkPermissions]);

  function dismiss() {
    try {
      sessionStorage.setItem(dismissedKey, "1");
    } catch {
      // The prompt is still dismissed for the current render.
    }
    setOpen(false);
  }

  if (!open) return null;
  return <div className="cm-permission-backdrop">
    <section className="cm-permission-sheet" role="dialog" aria-modal="true" aria-labelledby={`permission-title-${app}`}>
      <div className="cm-permission-grab" aria-hidden />
      <h2 id={`permission-title-${app}`}>Set up app permissions</h2>
      <p className="cm-permission-intro">Allow location and notifications so Fetcha can provide relevant updates. You can change these later in account settings.</p>
      {locationSupported && !locationGranted && <LocationPermissionSettings app={app} embedded onGranted={() => { setLocationGranted(true); finishIfEnabled(); }} />}
      {pushSupported && !pushEnabled && <PushSubscribe app={app} embedded onEnabled={() => { setPushEnabled(true); finishIfEnabled(); }} />}
      {Capacitor.isNativePlatform() && !pushSupported && <p className="cm-permission-status" role="status">
        {nativePushSetupMessage || "Native notifications are not configured for this app yet."}
      </p>}
      {!locationSupported && !pushSupported && !Capacitor.isNativePlatform() && <p className="cm-permission-status" role="status">
        This browser does not support location or push notifications.
      </p>}
      <button className="cm-button cm-button--secondary cm-permission-secondary" type="button" onClick={dismiss}>Not now</button>
    </section>
  </div>;
}
