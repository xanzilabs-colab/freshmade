"use client";

import { Capacitor } from "@capacitor/core";
import { Geolocation } from "@capacitor/geolocation";
import { useCallback, useEffect, useRef, useState } from "react";

export type AccurateLocation = { lat: number; lng: number; accuracy: number };

const options = { enableHighAccuracy: true, timeout: 12_000, maximumAge: 0 };

function locationErrorMessage(reason: unknown) {
  const error = typeof reason === "object" && reason !== null
    ? reason as { code?: number | string; message?: string }
    : {};
  const message = error?.message?.toLowerCase() ?? "";
  if (error?.code === 1 || error?.code === "OS-PLUG-GLOC-0003" || message.includes("permission")) {
    return "Location permission was denied. Allow location access in your browser or device settings and try again.";
  }
  if (message.includes("secure") || message.includes("https")) {
    return "Location access requires a secure HTTPS connection.";
  }
  if (message.includes("disabled") || message.includes("unavailable") || message.includes("location services") || error?.code === 2) {
    return "GPS is disabled or your location is unavailable. Turn on device location and try again.";
  }
  if (error?.code === 3 || message.includes("timeout")) {
    return "GPS timed out before a location was received. Check that location is enabled and try again.";
  }
  return "Could not read your location. Check device location settings and try again.";
}

export async function getCurrentPosition(): Promise<AccurateLocation> {
  try {
    if (Capacitor.isNativePlatform()) {
      let permission = await Geolocation.checkPermissions();
      if (permission.location !== "granted") {
        const accepted = window.confirm("FreshMade uses your location to set the delivery pin. Your location is saved only with the address or order you submit. Continue to the device permission prompt?");
        if (!accepted) throw new Error("Location permission was denied.");
        permission = await Geolocation.requestPermissions();
      }
      if (permission.location !== "granted") throw new Error("Location permission was denied.");
      const position = await Geolocation.getCurrentPosition(options);
      return {
        lat: position.coords.latitude,
        lng: position.coords.longitude,
        accuracy: position.coords.accuracy,
      };
    }

    if (!window.isSecureContext && window.location.hostname !== "localhost") {
      throw new Error("Location access requires a secure HTTPS connection.");
    }
    if (!navigator.geolocation) throw new Error("This device does not support location access.");
    const position = await new Promise<GeolocationPosition>((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, options);
    });
    return {
      lat: position.coords.latitude,
      lng: position.coords.longitude,
      accuracy: position.coords.accuracy,
    };
  } catch (reason) {
    throw new Error(locationErrorMessage(reason));
  }
}

export function useAccurateLocation() {
  const [location, setLocation] = useState<AccurateLocation | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const requestId = useRef(0);

  const locate = useCallback((): Promise<AccurateLocation> => {
    const currentRequest = ++requestId.current;
    setLoading(true);
    setError("");
    return getCurrentPosition().then((fix) => {
      if (requestId.current === currentRequest) setLocation(fix);
      return fix;
    }).catch((reason: unknown) => {
      const message = reason instanceof Error ? reason.message : locationErrorMessage(reason);
      if (requestId.current === currentRequest) setError(message);
      throw new Error(message);
    }).finally(() => {
      if (requestId.current === currentRequest) setLoading(false);
    });
  }, []);

  const cancel = useCallback(() => {
    requestId.current += 1;
    setLoading(false);
  }, []);

  useEffect(() => () => cancel(), [cancel]);

  return { location, loading, error, locate, cancel, clearError: () => setError("") };
}
