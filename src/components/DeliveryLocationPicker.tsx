"use client";

import { APILoadingStatus, Map, useApiLoadingStatus, useMap } from "@vis.gl/react-google-maps";
import { useCallback, useEffect, useRef, useState } from "react";
import { reverseGeocode } from "@/lib/geocoding";
import { useAccurateLocation } from "@/hooks/useAccurateLocation";
import styles from "./DeliveryLocationPicker.module.css";

type Point = { lat: number; lng: number };
type Selection = { formattedAddress: string; landmarkNote: string; lat: number; lng: number; accuracy: number | null };
type Props = {
  initialPoint: Point | null;
  initialLabel?: string;
  initialLandmarkNote?: string;
  initialAccuracy?: number | null;
  onClose: () => void;
  onConfirm: (selection: Selection) => void;
};
type TileStyle = "roadmap" | "satellite";

const defaultPoint = { lat: -24.305, lng: 29.465 };
const hasGoogleMapsKey = Boolean(process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY?.trim());

function MapIdleListener({ onIdle }: { onIdle: () => void }) {
  const map = useMap();
  useEffect(() => {
    if (!map) return;
    const listener = map.addListener("idle", onIdle);
    return () => listener.remove();
  }, [map, onIdle]);
  return null;
}

function MapController({ onReady }: { onReady: (map: google.maps.Map) => void }) {
  const map = useMap();
  useEffect(() => {
    if (map) onReady(map);
  }, [map, onReady]);
  return null;
}

export default function DeliveryLocationPicker({
  initialPoint,
  initialLabel = "",
  initialLandmarkNote = "",
  initialAccuracy = null,
  onClose,
  onConfirm,
}: Props) {
  const initialCenter = initialPoint ?? defaultPoint;
  const [point, setPoint] = useState(initialCenter);
  const addressText = initialLabel;
  const [area, setArea] = useState("");
  const [areaLookupMessage, setAreaLookupMessage] = useState("");
  const [landmarkNote, setLandmarkNote] = useState(initialLandmarkNote);
  const [accuracy, setAccuracy] = useState<number | null>(initialAccuracy);
  const poorInitialFix = initialAccuracy !== null && initialAccuracy > 30;
  const [tileStyle, setTileStyle] = useState<TileStyle>(poorInitialFix ? "satellite" : "roadmap");
  const [detailsExpanded, setDetailsExpanded] = useState(false);
  const [lookingUp, setLookingUp] = useState(false);
  const [error, setError] = useState("");
  const apiStatus = useApiLoadingStatus();
  const mapRef = useRef<google.maps.Map | null>(null);
  const lastCenter = useRef<Point>(initialCenter);
  const gpsPoint = useRef<Point | null>(poorInitialFix ? initialPoint : null);
  const [pinAdjustedAfterPoorFix, setPinAdjustedAfterPoorFix] = useState(!poorInitialFix);
  const [pinPositioned, setPinPositioned] = useState(Boolean(initialPoint));
  const accuracyRef = useRef<number | null>(initialAccuracy);
  const { locate, loading: locating, error: locationError } = useAccurateLocation();
  const onMapReady = useCallback((map: google.maps.Map) => { mapRef.current = map; }, []);

  useEffect(() => { accuracyRef.current = accuracy; }, [accuracy]);

  const updateCenter = useCallback(() => {
    const center = mapRef.current?.getCenter();
    if (!center) return;
    const next = { lat: center.lat(), lng: center.lng() };
    const moved = Math.abs(lastCenter.current.lat - next.lat) > 0.00001
      || Math.abs(lastCenter.current.lng - next.lng) > 0.00001;
    if (moved) setPinPositioned(true);
    if (moved && gpsPoint.current) {
      const movedFromGps = Math.abs(gpsPoint.current.lat - next.lat) > 0.00003
        || Math.abs(gpsPoint.current.lng - next.lng) > 0.00003;
      if (movedFromGps) setPinAdjustedAfterPoorFix(true);
    }
    lastCenter.current = next;
    setPoint(next);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setArea("");
    setAreaLookupMessage("");
    const timer = window.setTimeout(() => {
      setLookingUp(true);
      void reverseGeocode(point.lat, point.lng, controller.signal, accuracyRef.current ?? undefined).then((result) => {
        if (result) {
          setArea(result.formattedAddress);
        } else {
          setAreaLookupMessage("Pin set on map. No street address was found.");
        }
      }).catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          setAreaLookupMessage("Address lookup is unavailable. Your pin coordinates are still set.");
          console.error("Could not reverse-geocode the selected map point.", reason);
        }
      }).finally(() => {
        if (!controller.signal.aborted) setLookingUp(false);
      });
    }, 350);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [point.lat, point.lng]);

  async function handleUseCurrentLocation() {
    setError("");
    try {
      const fix = await locate();
      const next = { lat: fix.lat, lng: fix.lng };
      setPoint(next);
      setAccuracy(fix.accuracy);
      accuracyRef.current = fix.accuracy;
      lastCenter.current = next;
      gpsPoint.current = fix.accuracy > 30 ? next : null;
      setPinAdjustedAfterPoorFix(fix.accuracy <= 30);
      if (fix.accuracy > 30) setTileStyle("satellite");
      mapRef.current?.setCenter(next);
      mapRef.current?.setZoom(18);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : locationError || "Could not read your location.");
    }
  }

  function confirm() {
    if (!pinPositioned) {
      setError("Move the map to your delivery spot before confirming the pin.");
      return;
    }
    if (poorGpsNeedsPinAdjustment && (!pinAdjustedAfterPoorFix || tileStyle !== "satellite")) {
      setError("Your GPS accuracy is over 30 m. Keep satellite view on, move the map pin to your exact spot, and confirm again.");
      return;
    }
    onConfirm({ formattedAddress: area, landmarkNote: landmarkNote.trim(), lat: point.lat, lng: point.lng, accuracy });
  }

  const poorGpsNeedsPinAdjustment = accuracy !== null && accuracy > 30 && gpsPoint.current !== null;

  return <div className={styles.overlay} role="dialog" aria-modal="true" aria-labelledby="delivery-location-title">
    {hasGoogleMapsKey && apiStatus !== APILoadingStatus.FAILED && apiStatus !== APILoadingStatus.AUTH_FAILURE
      ? <Map
        className={styles.map}
        defaultCenter={initialCenter}
        defaultZoom={17}
        minZoom={3}
        maxZoom={21}
        mapTypeId={tileStyle}
        gestureHandling="greedy"
        disableDefaultUI
        onIdle={updateCenter}
      >
        <MapController onReady={onMapReady} />
        <MapIdleListener onIdle={updateCenter} />
      </Map>
      : <div className={styles.mapError} role="alert">{hasGoogleMapsKey ? "Google Maps could not load. Please try again later." : "Google Maps is not configured for this deployment. Please try again later."}</div>}
    <div className={styles.crosshair} aria-hidden="true"><span /></div>

    <header className={styles.header}>
      <div>
        <p>DELIVERY LOCATION</p>
        <h2 id="delivery-location-title">Pin your exact spot</h2>
      </div>
      <button type="button" className={styles.close} aria-label="Close location picker" onClick={onClose}>×</button>
    </header>

    <section className={styles.details}>
      <div className={styles.mapTools}>
        <div className={styles.layers} aria-label="Map style">
          <button type="button" aria-pressed={tileStyle === "roadmap"} onClick={() => setTileStyle("roadmap")}>Map</button>
          <button type="button" aria-pressed={tileStyle === "satellite"} onClick={() => setTileStyle("satellite")}>Satellite</button>
        </div>
        <button type="button" className={styles.locate} aria-busy={locating} disabled={locating || !hasGoogleMapsKey} onClick={() => void handleUseCurrentLocation()}>
          {locating ? "Finding you…" : "Use my location"}
        </button>
      </div>
      <p className={styles.address} aria-live="polite">
        <strong>{lookingUp ? "Finding area…" : area || areaLookupMessage || "Move the map to set your delivery point"}</strong>
        <small>{!pinPositioned
          ? "Move the map to set a delivery pin"
          : accuracy === null
            ? `${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}`
            : `GPS accuracy ±${Math.round(accuracy)} m · ${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}`}</small>
      </p>
      {poorGpsNeedsPinAdjustment && <p className={styles.error} role="status">GPS accuracy is over 30 m. Satellite view is required; adjust the map pin to confirm your exact spot.</p>}
      <button
        type="button"
        className={styles.detailsToggle}
        aria-expanded={detailsExpanded}
        onClick={() => setDetailsExpanded((expanded) => !expanded)}
      >
        {detailsExpanded ? "Hide address details" : "Add street and driver note"}
      </button>
      {detailsExpanded && <div className={styles.expandedDetails}>
        <div className={styles.streetDetails}>
          <strong>House number and street</strong>
          <p>{addressText || "Enter the street in the address form after confirming the pin."}</p>
        </div>
        <label>
          House Number / Zone / Landmark Note
          <input
            value={landmarkNote}
            maxLength={500}
            onChange={(event) => setLandmarkNote(event.target.value)}
            placeholder="e.g. Zone F, next to the blue spaza shop"
          />
        </label>
      </div>}
      {error && <p className={styles.error} role="status">{error}</p>}
      {locationError && !error && <p className={styles.error} role="status">{locationError}</p>}
      <div className={styles.actions}>
        <button type="button" onClick={onClose}>Cancel</button>
        <button type="button" className={styles.confirm} disabled={!hasGoogleMapsKey} onClick={confirm}>Confirm location</button>
      </div>
      <small className={styles.credit}>Map data © Google Maps</small>
    </section>
  </div>;
}
