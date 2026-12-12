"use client";

import { Capacitor } from "@capacitor/core";
import { Geolocation } from "@capacitor/geolocation";
import { useCallback, useEffect, useRef, useState } from "react";

export type AccurateLocation = { lat: number; lng: number; accuracy: number };

const options = { enableHighAccuracy: true, timeout: 12_000, maximumAge: 0 };
const lockTimeoutMs = 10_000;

function locationErrorMessage(reason: unknown) {
  const error = reason as { code?: number | string; message?: string };
  const message = error?.message?.toLowerCase() ?? "";
  if (error?.code === 1 || error?.code === "OS-PLUG-GLOC-0003" || message.includes("permission")) {
    return "Location permission was denied. Allow location access in your browser or device settings and try again.";
  }
  if (message.includes("secure") || message.includes("https")) {
    return "Location access requires a secure HTTPS connection.";
  }
  if (message.includes("no location fix") || message.includes("10 seconds")) {
    return "GPS did not provide a location fix within 10 seconds. Check device location settings and try again.";
  }
  if (message.includes("disabled") || message.includes("unavailable") || error?.code === 2) {
    return "GPS is disabled or your location is unavailable. Turn on device location and try again.";
  }
  if (error?.code === 3 || message.includes("timeout")) {
    return "GPS timed out before a location was received. Check that location is enabled and try again.";
  }
  return "Could not read your location. Check device location settings and try again.";
}

export function useAccurateLocation() {
  const [location, setLocation] = useState<AccurateLocation | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const cancelRef = useRef<(() => void) | null>(null);

  const locate = useCallback((): Promise<AccurateLocation> => {
    cancelRef.current?.();
    setLoading(true);
    setError("");

    return new Promise((resolve, reject) => {
      const native = Capacitor.isNativePlatform();
      let watchId: string | null = null;
      let browserWatchId: number | null = null;
      let best: AccurateLocation | null = null;
      let accurateReadingCount = 0;
      let settled = false;
      let stopLockTimer = () => {};

      const clearWatch = () => {
        if (watchId) {
          const id = watchId;
          watchId = null;
          void Geolocation.clearWatch({ id }).catch((reason: unknown) => {
            console.error("Could not stop the native location watch.", reason);
          });
        }
        if (browserWatchId !== null && navigator.geolocation) {
          navigator.geolocation.clearWatch(browserWatchId);
          browserWatchId = null;
        }
      };

      const finish = (fix: AccurateLocation | null, failure?: Error) => {
        if (settled) return;
        settled = true;
        stopLockTimer();
        clearWatch();
        if (cancelRef.current === cancel) cancelRef.current = null;
        setLoading(false);
        if (fix) {
          setLocation(fix);
          resolve(fix);
        } else {
          const result = failure ?? new Error("No location fix was received within 10 seconds.");
          const message = locationErrorMessage(result);
          setError(message);
          reject(new Error(message));
        }
      };

      const cancel = () => finish(null, new Error("Location request was cancelled."));
      const accept = (latitude: number, longitude: number, accuracy: number) => {
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || !Number.isFinite(accuracy)) return;
        const fix = { lat: latitude, lng: longitude, accuracy };
        if (!best || fix.accuracy < best.accuracy) best = fix;
        if (fix.accuracy <= 25) accurateReadingCount += 1;
        if (accurateReadingCount >= 3 || (accurateReadingCount >= 2 && best.accuracy <= 10)) finish(best);
      };
      const fail = (reason: unknown) => {
        if (best) finish(best);
        else finish(null, reason instanceof Error ? reason : new Error(locationErrorMessage(reason)));
      };
      const startLockTimer = () => {
        const timer = window.setTimeout(() => {
          if (best) finish(best);
          else finish(null, new Error("No location fix was received within 10 seconds."));
        }, lockTimeoutMs);
        stopLockTimer = () => window.clearTimeout(timer);
      };

      cancelRef.current = cancel;

      void (async () => {
        try {
          if (native) {
            let permission = await Geolocation.checkPermissions();
            if (permission.location !== "granted") permission = await Geolocation.requestPermissions();
            if (settled) return;
            if (permission.location !== "granted") {
              throw new Error("Location permission was denied.");
            }
            startLockTimer();
            const id = await Geolocation.watchPosition(options, (position, watchError) => {
              if (watchError) fail(watchError);
              else if (position) accept(position.coords.latitude, position.coords.longitude, position.coords.accuracy);
            });
            if (settled) {
              void Geolocation.clearWatch({ id }).catch((reason: unknown) => {
                console.error("Could not stop the native location watch.", reason);
              });
            }
            else watchId = id;
            return;
          }

          if (!window.isSecureContext && window.location.hostname !== "localhost") {
            throw new Error("Location access requires a secure HTTPS connection.");
          }
          if (settled) return;
          if (!navigator.geolocation) throw new Error("This device does not support location access.");
          startLockTimer();
          browserWatchId = navigator.geolocation.watchPosition(
            ({ coords }) => accept(coords.latitude, coords.longitude, coords.accuracy),
            fail,
            options,
          );
        } catch (reason) {
          fail(reason);
        }
      })();
    });
  }, []);

  const cancel = useCallback(() => cancelRef.current?.(), []);

  useEffect(() => () => cancel(), [cancel]);

  return { location, loading, error, locate, cancel, clearError: () => setError("") };
}
