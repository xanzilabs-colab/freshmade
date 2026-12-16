"use client";

import { useEffect, useState } from "react";
import type { LatLng } from "@/lib/geo";

function asLatLng(value: unknown): LatLng | null {
  if (!value || typeof value !== "object") return null;
  const point = value as { lat?: unknown; lng?: unknown };
  if (typeof point.lat !== "number" || typeof point.lng !== "number") return null;
  if (!Number.isFinite(point.lat) || Math.abs(point.lat) > 90 || !Number.isFinite(point.lng) || Math.abs(point.lng) > 180) return null;
  return { lat: point.lat, lng: point.lng };
}

function readSelectedDeliveryLocation() {
  try {
    return asLatLng(JSON.parse(localStorage.getItem("freshamade-location") ?? "null"));
  } catch {
    return null;
  }
}

export function useSelectedDeliveryLocation() {
  const [location, setLocation] = useState<LatLng | null>(null);

  useEffect(() => {
    setLocation(readSelectedDeliveryLocation());
    const onLocationUpdated = (event: Event) => {
      setLocation(asLatLng((event as CustomEvent<unknown>).detail) ?? readSelectedDeliveryLocation());
    };
    window.addEventListener("freshmade:location-updated", onLocationUpdated);
    return () => window.removeEventListener("freshmade:location-updated", onLocationUpdated);
  }, []);

  return location;
}
