"use client";

import L from "leaflet";
import { useCallback, useEffect, useRef, useState } from "react";
import { MapContainer, TileLayer, useMap, useMapEvents } from "react-leaflet";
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
type TileStyle = "street" | "satellite";

const defaultPoint = { lat: -24.3050, lng: 29.4650 };
const hereApiKey = process.env.NEXT_PUBLIC_HERE_API_KEY?.trim() ?? "";
const hereStreetTiles = `https://maps.hereapi.com/v3/base/mc/{z}/{x}/{y}/png8?style=explore.day&size=256&apiKey=${encodeURIComponent(hereApiKey)}`;
const hereSatelliteTiles = `https://maps.hereapi.com/v3/base/mc/{z}/{x}/{y}/png8?style=explore.satellite&size=256&apiKey=${encodeURIComponent(hereApiKey)}`;
const voyagerTiles = "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png";
const satelliteTiles = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
const hereAttribution = '&copy; <a href="https://www.here.com/">HERE</a>';
const voyagerAttribution = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>';
const satelliteAttribution = "Tiles &copy; Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community";

function MapEvents({ onCenterChange }: { onCenterChange: (center: Point) => void }) {
  const map = useMap();
  useMapEvents({
    moveend() {
      const center = map.getCenter();
      onCenterChange({ lat: center.lat, lng: center.lng });
    },
  });
  return null;
}

function MapControls({ onReady }: { onReady: (map: L.Map) => void }) {
  const map = useMap();
  useEffect(() => onReady(map), [map, onReady]);
  return null;
}

export default function DeliveryLocationPicker({ initialPoint, initialLabel = "", initialLandmarkNote = "", initialAccuracy = null, onClose, onConfirm }: Props) {
  const initialCenter = initialPoint ?? defaultPoint;
  const [point, setPoint] = useState(initialCenter);
  const [formattedAddress, setFormattedAddress] = useState(initialLabel);
  const [landmarkNote, setLandmarkNote] = useState(initialLandmarkNote);
  const [accuracy, setAccuracy] = useState<number | null>(initialAccuracy);
  const [tileStyle, setTileStyle] = useState<TileStyle>("street");
  const [usingFallbackTiles, setUsingFallbackTiles] = useState(!hereApiKey);
  const [lookingUp, setLookingUp] = useState(false);
  const [error, setError] = useState("");
  const accuracyRef = useRef<number | null>(initialAccuracy);
  // true = the address text is the user's (or came from a chosen suggestion), so don't overwrite it
  const addressEdited = useRef(initialLabel.trim().length > 0);
  useEffect(() => { accuracyRef.current = accuracy; }, [accuracy]);
  const mapRef = useRef<L.Map | null>(null);
  const lastCenter = useRef<Point>(initialCenter);
  const lastGpsPoint = useRef<Point | null>(initialAccuracy !== null ? initialPoint : null);
  const { locate, loading: locating, error: locationError } = useAccurateLocation();
  const onMapReady = useCallback((map: L.Map) => { mapRef.current = map; }, []);
  const fallbackToPublicTiles = useCallback(() => {
    if (!usingFallbackTiles) setUsingFallbackTiles(true);
  }, [usingFallbackTiles]);

  function selectTileStyle(style: TileStyle) {
    setTileStyle(style);
    setUsingFallbackTiles(!hereApiKey);
  }

  const updateCenter = useCallback((center: Point) => {
    setPoint(center);
    const moved = Math.abs(lastCenter.current.lat - center.lat) > 0.00001
      || Math.abs(lastCenter.current.lng - center.lng) > 0.00001;
    if (moved) {
      addressEdited.current = false;
      setFormattedAddress("");
      const gpsPoint = lastGpsPoint.current;
      if (!gpsPoint || Math.abs(gpsPoint.lat - center.lat) > 0.00001 || Math.abs(gpsPoint.lng - center.lng) > 0.00001) {
        setAccuracy(null);
      }
    }
    lastCenter.current = center;
  }, []);

  useEffect(() => {
    if (addressEdited.current) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setLookingUp(true);
      void reverseGeocode(point.lat, point.lng, controller.signal, accuracyRef.current ?? undefined).then((result) => {
        if (result && !addressEdited.current) {
          setFormattedAddress(result.formattedAddress);
          setError("");
        }
      }).catch((reason: unknown) => {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not look up this address.");
      }).finally(() => {
        if (!controller.signal.aborted) setLookingUp(false);
      });
    }, 400);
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
      lastGpsPoint.current = next;
      addressEdited.current = false;
      setFormattedAddress("");
      setPoint(next);
      setAccuracy(fix.accuracy);
      mapRef.current?.setView([fix.lat, fix.lng], 18);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : locationError || "Could not read your location.");
    }
  }

  function confirm() {
    const address = formattedAddress.trim() || `Unlisted location · ${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}`;
    onConfirm({ formattedAddress: address, landmarkNote: landmarkNote.trim(), lat: point.lat, lng: point.lng, accuracy });
  }

  return <div className={styles.overlay} role="dialog" aria-modal="true" aria-labelledby="delivery-location-title">
    <MapContainer
      center={[initialCenter.lat, initialCenter.lng]}
      zoom={16}
      minZoom={3}
      maxZoom={22}
      zoomControl={false}
      scrollWheelZoom
      className={styles.map}
    >
      <TileLayer
        key={`${tileStyle}-${usingFallbackTiles ? "fallback" : "here"}`}
        url={usingFallbackTiles
          ? tileStyle === "street" ? voyagerTiles : satelliteTiles
          : tileStyle === "street" ? hereStreetTiles : hereSatelliteTiles}
        attribution={usingFallbackTiles
          ? tileStyle === "street" ? voyagerAttribution : satelliteAttribution
          : hereAttribution}
        maxNativeZoom={19}
        maxZoom={22}
        eventHandlers={{ tileerror: fallbackToPublicTiles }}
      />
      <MapControls onReady={onMapReady} />
      <MapEvents onCenterChange={updateCenter} />
    </MapContainer>
    <div className={styles.crosshair} aria-hidden="true"><span /></div>

    <header className={styles.header}>
      <div>
        <p>DELIVERY LOCATION</p>
        <h2 id="delivery-location-title">Pin your exact spot</h2>
      </div>
      <button type="button" className={styles.close} aria-label="Close location picker" onClick={onClose}>×</button>
    </header>

    <div className={styles.mapTools}>
      <div className={styles.layers} aria-label="Map style">
        <button type="button" aria-pressed={tileStyle === "street"} onClick={() => selectTileStyle("street")}>Map</button>
        <button type="button" aria-pressed={tileStyle === "satellite"} onClick={() => selectTileStyle("satellite")}>Satellite</button>
      </div>
      <button type="button" className={styles.locate} aria-busy={locating} disabled={locating} onClick={() => void handleUseCurrentLocation()}>
        {locating ? "Finding you…" : "Use my location"}
      </button>
    </div>

    <section className={styles.details}>
            <label>
        Street address {lookingUp && <em>(looking up…)</em>}
        <input
          value={formattedAddress}
          maxLength={200}
          onChange={(event) => { addressEdited.current = true; setFormattedAddress(event.target.value); }}
          placeholder="Street, area, town. Edit if this isn't right"
        />
      </label>
      <p className={styles.address} aria-live="polite">
        <small>{accuracy === null ? `${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}` : `GPS accuracy ±${Math.round(accuracy)} m · ${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}`}</small>
      </p>
      <label>
        House Number / Zone / Landmark Note
        <input
          value={landmarkNote}
          maxLength={500}
          onChange={(event) => setLandmarkNote(event.target.value)}
          placeholder="e.g. Zone F, next to the blue spaza shop"
        />
      </label>
      {error && <p className={styles.error} role="status">{error}</p>}
      {locationError && !error && <p className={styles.error} role="status">{locationError}</p>}
      <div className={styles.actions}>
        <button type="button" onClick={onClose}>Cancel</button>
        <button type="button" className={styles.confirm} onClick={confirm}>Confirm location</button>
      </div>
      <small className={styles.credit}>© OpenStreetMap contributors · CARTO · Esri</small>
    </section>
  </div>;
}
