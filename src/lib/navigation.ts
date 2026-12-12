import { Capacitor } from "@capacitor/core";

export function googleMapsNavigationUrl(destLat: number, destLng: number, originLat?: number, originLng?: number) {
  if (![destLat, destLng].every(Number.isFinite) || Math.abs(destLat) > 90 || Math.abs(destLng) > 180) {
    throw new Error("A valid destination is required to open Google Maps.");
  }
  if ((originLat === undefined) !== (originLng === undefined)
    || (originLat !== undefined && (!Number.isFinite(originLat) || Math.abs(originLat) > 90))
    || (originLng !== undefined && (!Number.isFinite(originLng) || Math.abs(originLng) > 180))) {
    throw new Error("The origin coordinates are invalid.");
  }

  const url = new URL("https://www.google.com/maps/dir/");
  url.searchParams.set("api", "1");
  url.searchParams.set("destination", `${destLat},${destLng}`);
  url.searchParams.set("travelmode", "driving");
  url.searchParams.set("dir_action", "navigate");
  if (originLat !== undefined && originLng !== undefined) url.searchParams.set("origin", `${originLat},${originLng}`);
  return url.toString();
}

export function openGoogleMapsNavigation(destLat: number, destLng: number, originLat?: number, originLng?: number) {
  const url = googleMapsNavigationUrl(destLat, destLng, originLat, originLng);
  if (typeof window === "undefined") throw new Error("Google Maps navigation can only be opened in a browser.");

  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android") {
    const fallback = encodeURIComponent(url);
    const intentUrl = `intent://www.google.com/maps/dir/?${new URL(url).searchParams.toString()}#Intent;scheme=https;package=com.google.android.apps.maps;S.browser_fallback_url=${fallback};end`;
    window.location.assign(intentUrl);
    return;
  }

  const opened = window.open(url, "_blank");
  if (!opened) window.location.assign(url);
  else opened.opener = null;
}
