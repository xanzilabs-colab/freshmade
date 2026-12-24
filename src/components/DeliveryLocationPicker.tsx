"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { TomTomMapCanvas } from "@/components/maps/tomtom-map-canvas";
import { OpenStreetMapCanvas } from "@/components/maps/openstreetmap-canvas";
import { isTomTomAvailable, reverseGeocode, type TomTomMapHandle } from "@/lib/maps/tomtom";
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

export default function DeliveryLocationPicker({
  initialPoint,
  initialLabel = "",
  initialLandmarkNote = "",
  initialAccuracy = null,
  onClose,
  onConfirm,
}: Props) {
  const initialCenter = initialPoint ?? defaultPoint;
  const [point, setPoint] = useState<Point | null>(initialPoint);
  const [manualLat, setManualLat] = useState(initialPoint ? String(initialPoint.lat) : "");
  const [manualLng, setManualLng] = useState(initialPoint ? String(initialPoint.lng) : "");
  const addressText = initialLabel;
  const [area, setArea] = useState("");
  const [areaLookupMessage, setAreaLookupMessage] = useState("");
  const [accuracy, setAccuracy] = useState<number | null>(initialAccuracy);
  const landmarkNote = initialLandmarkNote;
  const poorInitialFix = initialAccuracy !== null && initialAccuracy > 30;
  const [tileStyle, setTileStyle] = useState<TileStyle>(poorInitialFix ? "satellite" : "roadmap");
  const [lookingUp, setLookingUp] = useState(false);
  const [error, setError] = useState("");
  const mapRef = useRef<TomTomMapHandle | null>(null);
  const lastCenter = useRef<Point>(initialCenter);
  const gpsPoint = useRef<Point | null>(poorInitialFix ? initialPoint : null);
  const [pinAdjustedAfterPoorFix, setPinAdjustedAfterPoorFix] = useState(!poorInitialFix);
  const [pinPositioned, setPinPositioned] = useState(Boolean(initialPoint));
  const accuracyRef = useRef<number | null>(initialAccuracy);
  const { locate, loading: locating, error: locationError } = useAccurateLocation();
  const [mapError, setMapError] = useState("");
  const hasTomTomMap = isTomTomAvailable() && !mapError;
  const onMapReady = useCallback((map: TomTomMapHandle) => { mapRef.current = map; }, []);

  useEffect(() => { accuracyRef.current = accuracy; }, [accuracy]);

  const updateCenter = useCallback((next: Point) => {
    const moved = Math.abs(lastCenter.current.lat - next.lat) > 0.00001
      || Math.abs(lastCenter.current.lng - next.lng) > 0.00001;
    if (moved) {
      setPinPositioned(true);
      setError("");
    }
    if (moved && gpsPoint.current) {
      const movedFromGps = Math.abs(gpsPoint.current.lat - next.lat) > 0.00003
        || Math.abs(gpsPoint.current.lng - next.lng) > 0.00003;
      if (movedFromGps) setPinAdjustedAfterPoorFix(true);
    }
    lastCenter.current = next;
    setPoint(next);
    setManualLat(String(next.lat));
    setManualLng(String(next.lng));
  }, []);

  useEffect(() => {
    if (!point) return;
    const controller = new AbortController();
    setArea("");
    setAreaLookupMessage("");
    const timer = window.setTimeout(() => {
      setLookingUp(true);
      void reverseGeocode(point.lat, point.lng, controller.signal, (message) => setAreaLookupMessage(message)).then((result) => {
        if (result) {
          setArea(result.formattedAddress);
        } else {
          setAreaLookupMessage("Pin set on map. You can type the address yourself.");
        }
      }).catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          setAreaLookupMessage("Pin set on map. Address lookup is unavailable.");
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
  }, [point]);

  async function handleUseCurrentLocation() {
    setError("");
    try {
      const fix = await locate();
      const next = { lat: fix.lat, lng: fix.lng };
      setPoint(next);
      setManualLat(String(next.lat));
      setManualLng(String(next.lng));
      setAccuracy(fix.accuracy);
      accuracyRef.current = fix.accuracy;
      lastCenter.current = next;
      gpsPoint.current = fix.accuracy > 30 ? next : null;
      setPinAdjustedAfterPoorFix(fix.accuracy <= 30);
      setPinPositioned(true);
      if (fix.accuracy > 30 && hasTomTomMap) setTileStyle("satellite");
      mapRef.current?.setCenter(next);
      mapRef.current?.setZoom(18);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : locationError || "Could not read your location.");
    }
  }

  const poorGpsNeedsPinAdjustment = accuracy !== null
    && accuracy > 30
    && gpsPoint.current !== null
    && (!pinAdjustedAfterPoorFix || (hasTomTomMap && tileStyle !== "satellite"));

  function confirm() {
    if (!pinPositioned || !point) {
      setError("Use your location, move the map, or enter coordinates before confirming the pin.");
      return;
    }
    if (poorGpsNeedsPinAdjustment) {
      setError("GPS accuracy is over 30 m. Check and adjust the pin before confirming.");
      return;
    }
    onConfirm({ formattedAddress: area, landmarkNote: landmarkNote.trim(), lat: point.lat, lng: point.lng, accuracy });
  }

  return <div className={styles.overlay} role="dialog" aria-modal="true" aria-labelledby="delivery-location-title">
    {hasTomTomMap
      ? <TomTomMapCanvas
        className={styles.map}
        center={point ?? initialCenter}
        zoom={17}
        style={tileStyle === "satellite" ? "streetSatellite" : "streetLight"}
        onReady={onMapReady}
        onError={(message) => {
          console.error("TomTom map failed; falling back to OpenStreetMap for pin placement.", message);
          setMapError(message);
        }}
        onMoveEnd={updateCenter}
      />
      : <OpenStreetMapCanvas
        className={styles.map}
        center={point ?? initialCenter}
        zoom={16}
        onMoveEnd={updateCenter}
      />}
    <div className={styles.crosshair} aria-hidden="true"><span /></div>

    <header className={styles.header}>
      <div>
        <p>DELIVERY LOCATION</p>
        <h2 id="delivery-location-title">Pin your exact spot</h2>
      </div>
      <button type="button" className={styles.close} aria-label="Close location picker" onClick={onClose}>×</button>
    </header>

    <div className={styles.mapTools} role="group" aria-label="Location controls">
      <button type="button" className={styles.mapTool} aria-label="Zoom in" onClick={() => mapRef.current?.setZoom(mapRef.current.getZoom() + 1)}>+</button>
      <button type="button" className={styles.mapTool} aria-label="Zoom out" onClick={() => mapRef.current?.setZoom(mapRef.current.getZoom() - 1)}>−</button>
      {hasTomTomMap && <>
        <button
          type="button"
          className={styles.mapTool}
          aria-label="Map view"
          aria-pressed={tileStyle === "roadmap"}
          onClick={() => { setTileStyle("roadmap"); setError(""); }}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3z" /><path d="M9 3v15m6-12v15" /></svg>
        </button>
        <button
          type="button"
          className={styles.mapTool}
          aria-label="Satellite view"
          aria-pressed={tileStyle === "satellite"}
          onClick={() => { setTileStyle("satellite"); setError(""); }}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3" /><circle cx="16" cy="8" r="1.5" /><path d="m4 17 5-5 4 4 3-3 4 4" /></svg>
        </button>
      </>}
      <button
        type="button"
        className={styles.mapTool}
        aria-label={locating ? "Getting your location" : "Use my location"}
        aria-busy={locating}
        disabled={locating}
        onClick={() => void handleUseCurrentLocation()}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7" /><circle cx="12" cy="12" r="2" /><path d="M12 2v3m0 14v3M2 12h3m14 0h3" /></svg>
      </button>
    </div>

    <p className={styles.address} aria-live="polite">
      <strong>{lookingUp ? "Finding area…" : area || areaLookupMessage || addressText || "Move the map to set your delivery point"}</strong>
      <small>{!pinPositioned
        ? "Move the map to set a delivery pin"
        : accuracy === null
          ? point ? `${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}` : "No coordinates set"
          : point ? `GPS accuracy ±${Math.round(accuracy)} m · ${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}` : "No coordinates set"}</small>
      {(error || locationError || poorGpsNeedsPinAdjustment) && <span className={styles.error} role="alert">
        {error || locationError || "GPS accuracy is over 30 m. Check and adjust the pin before confirming."}
      </span>}
    </p>

    <div className={styles.actions}>
      {!hasTomTomMap && <div className="grid grid-cols-2 gap-2 text-left">
        <label className="text-xs font-semibold">Latitude
          <input className="field mt-1" type="number" step="any" min="-90" max="90" value={manualLat} onChange={(event) => {
            const value = event.target.value;
            setManualLat(value);
            gpsPoint.current = null;
            const lat = Number(value);
            const lng = Number(manualLng);
            if (value && manualLng && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
              const next = { lat, lng };
              setPoint(next);
              setPinPositioned(true);
              setPinAdjustedAfterPoorFix(true);
              setAccuracy(null);
            } else {
              setPoint(null);
              setPinPositioned(false);
            }
          }} />
        </label>
        <label className="text-xs font-semibold">Longitude
          <input className="field mt-1" type="number" step="any" min="-180" max="180" value={manualLng} onChange={(event) => {
            const value = event.target.value;
            setManualLng(value);
            gpsPoint.current = null;
            const lat = Number(manualLat);
            const lng = Number(value);
            if (manualLat && value && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
              const next = { lat, lng };
              setPoint(next);
              setPinPositioned(true);
              setPinAdjustedAfterPoorFix(true);
              setAccuracy(null);
            } else {
              setPoint(null);
              setPinPositioned(false);
            }
          }} />
        </label>
      </div>}
      <button type="button" className={styles.confirm} disabled={!point || !pinPositioned} onClick={confirm}>Confirm location</button>
    </div>
  </div>;
}
