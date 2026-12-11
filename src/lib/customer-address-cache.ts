"use client";

import { ensureCustomerSession } from "./customer-session";

export type CachedDeliveryLocation = {
  lat: number;
  lng: number;
  label: string;
};

export function readCachedDeliveryLocation(): CachedDeliveryLocation | null {
  try {
    const value = JSON.parse(localStorage.getItem("freshamade-location") ?? "null") as Partial<CachedDeliveryLocation> | null;
    const label = typeof value?.label === "string" ? value.label.trim() : "";
    if (
      value &&
      Number.isFinite(value.lat) &&
      Number.isFinite(value.lng) &&
      label &&
      label !== "Current location" &&
      label.length <= 200
    ) {
      return { lat: value.lat as number, lng: value.lng as number, label };
    }
  } catch {
    return null;
  }
  return null;
}

export async function saveCachedDeliveryLocation(location: CachedDeliveryLocation) {
  await ensureCustomerSession();
  const response = await fetch("/api/account/addresses", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      label: "Recovered address",
      landmark: location.label,
      note: "",
      lat: location.lat,
      lng: location.lng,
      isDefault: false,
    }),
  });
  const result = await response.json() as { error?: string };
  if (!response.ok) throw new Error(result.error ?? "Could not save this address to your account.");
}
