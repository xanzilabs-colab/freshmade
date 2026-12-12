"use client";

import { APILoadingStatus, Map, Marker, Rectangle, useApiLoadingStatus, useMap } from "@vis.gl/react-google-maps";
import { useCallback, useEffect, useState } from "react";

export type MapPoint = { lat: number; lng: number };
export type MapBounds = { south: number; west: number; north: number; east: number };
export type MapSelection =
  | { mode: "pin"; lat: number; lng: number; source: "map_pin"; accuracy: number | null; satelliteConfirmed: true }
  | { mode: "area"; lat: number; lng: number; areaBounds: MapBounds; source: "map_pin"; accuracy: number | null; satelliteConfirmed: true };

type Props = {
  initialCenter: MapPoint;
  initialPin: MapPoint | null;
  initialAreaBounds: MapBounds | null;
  initialAccuracy?: number | null;
  onClose: () => void;
  onConfirm: (selection: MapSelection) => void;
};

type MapTool = "pin" | "area" | null;
type TileStyle = "roadmap" | "satellite";
const hasGoogleMapsKey = Boolean(process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY?.trim());

function MapController({ locked, onReady }: { locked: boolean; onReady: (map: google.maps.Map) => void }) {
  const map = useMap();
  useEffect(() => {
    if (!map) return;
    onReady(map);
    map.setOptions({ gestureHandling: locked ? "none" : "greedy", disableDoubleClickZoom: locked });
  }, [locked, map, onReady]);
  return null;
}

function MapCameraListener({ initialCenter, onMoved }: { initialCenter: MapPoint; onMoved: () => void }) {
  const map = useMap();
  useEffect(() => {
    if (!map) return;
    const listener = map.addListener("idle", () => {
      const center = map.getCenter();
      if (!center) return;
      if (Math.abs(center.lat() - initialCenter.lat) > 0.00003
        || Math.abs(center.lng() - initialCenter.lng) > 0.00003) onMoved();
    });
    return () => listener.remove();
  }, [initialCenter.lat, initialCenter.lng, map, onMoved]);
  return null;
}

export default function VendorLocationMapPicker({
  initialCenter,
  initialPin,
  initialAreaBounds,
  initialAccuracy = null,
  onClose,
  onConfirm,
}: Props) {
  const [map, setMap] = useState<google.maps.Map | null>(null);
  const [tileStyle, setTileStyle] = useState<TileStyle>(initialAccuracy !== null && initialAccuracy > 30 ? "satellite" : "roadmap");
  const [locked, setLocked] = useState(false);
  const [tool, setTool] = useState<MapTool>(null);
  const [pin, setPin] = useState<MapPoint | null>(initialPin);
  const [areaBounds, setAreaBounds] = useState<MapBounds | null>(initialAreaBounds);
  const [areaStart, setAreaStart] = useState<MapPoint | null>(null);
  const [selectionMode, setSelectionMode] = useState<"pin" | "area" | null>(null);
  const [pinConfirmed, setPinConfirmed] = useState(false);
  const [movedFromPoorGps, setMovedFromPoorGps] = useState(initialAccuracy === null || initialAccuracy <= 30);
  const [message, setMessage] = useState("");
  const apiStatus = useApiLoadingStatus();
  const onMapReady = useCallback((instance: google.maps.Map) => setMap(instance), []);
  const markMovedFromGps = useCallback(() => setMovedFromPoorGps(true), []);

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);

  const poorFixNeedsMove = initialAccuracy !== null && initialAccuracy > 30;
  const instructions = !locked
    ? "Move and zoom the map to your shop, then switch to satellite and lock the map."
    : tool === "pin"
      ? "Tap your exact shop entrance on the satellite map."
      : tool === "area"
        ? "Tap two opposite corners to draw the operating area. A confirmed satellite pin is still required."
        : "Map locked. Add a pickup pin or draw an operating area.";

  function placePin(position: MapPoint) {
    if (tileStyle !== "satellite") {
      setMessage("Switch to satellite view before placing or confirming the shop pin.");
      return;
    }
    if (poorFixNeedsMove && !movedFromPoorGps) {
      setMessage("GPS accuracy is over 30 m. Move the map away from the GPS estimate, then place the exact pin in satellite view.");
      return;
    }
    setPin(position);
    setPinConfirmed(true);
    setSelectionMode("pin");
    setMessage("Satellite pickup pin confirmed. You can now confirm this location.");
  }

  function placeAreaCorner(position: MapPoint) {
    if (!areaStart) {
      setAreaStart(position);
      setMessage("Tap the opposite corner of the operating area.");
      return;
    }
    const bounds = {
      south: Math.min(areaStart.lat, position.lat),
      west: Math.min(areaStart.lng, position.lng),
      north: Math.max(areaStart.lat, position.lat),
      east: Math.max(areaStart.lng, position.lng),
    };
    if (bounds.north - bounds.south < 0.0001 || bounds.east - bounds.west < 0.0001) {
      setAreaStart(null);
      setMessage("Choose corners farther apart to draw a larger operating area.");
      return;
    }
    setAreaBounds(bounds);
    setAreaStart(null);
    setSelectionMode("area");
    setMessage("Operating area drawn. Confirmed satellite pickup pin is required to save.");
  }

  function confirmSelection() {
    if (!pinConfirmed || !pin || tileStyle !== "satellite") return;
    if (selectionMode === "area" && areaBounds) {
      onConfirm({
        mode: "area",
        lat: pin.lat,
        lng: pin.lng,
        areaBounds,
        source: "map_pin",
        accuracy: initialAccuracy,
        satelliteConfirmed: true,
      });
    } else {
      onConfirm({ mode: "pin", ...pin, source: "map_pin", accuracy: initialAccuracy, satelliteConfirmed: true });
    }
  }

  return <div className="fixed inset-0 z-[100] bg-[#18251c]" role="dialog" aria-modal="true" aria-label="Choose your shop location">
    {hasGoogleMapsKey && apiStatus !== APILoadingStatus.FAILED && apiStatus !== APILoadingStatus.AUTH_FAILURE
      ? <Map
        className="absolute inset-0 h-full w-full"
        defaultCenter={initialCenter}
        defaultZoom={17}
        maxZoom={21}
        mapTypeId={tileStyle}
        gestureHandling={locked ? "none" : "greedy"}
        disableDefaultUI
        onClick={(event) => {
          if (!locked || !event.detail.latLng) return;
          const point = { lat: event.detail.latLng.lat, lng: event.detail.latLng.lng };
          if (tool === "pin") placePin(point);
          if (tool === "area") placeAreaCorner(point);
        }}
      >
        <MapController locked={locked} onReady={onMapReady} />
        <MapCameraListener initialCenter={initialCenter} onMoved={markMovedFromGps} />
        {pin && <Marker position={pin} title="Confirmed vendor pickup pin" />}
        {areaBounds && <Rectangle
          bounds={{ north: areaBounds.north, south: areaBounds.south, east: areaBounds.east, west: areaBounds.west }}
          strokeColor="#1d5a3c"
          strokeWeight={3}
          fillColor="#8ebf72"
          fillOpacity={0.22}
          clickable={false}
        />}
      </Map>
      : <div className="absolute inset-0 grid place-items-center p-8 text-center font-bold text-white" role="alert">{hasGoogleMapsKey ? "Google Maps could not load. Please try again later." : "Google Maps is not configured for this deployment."}</div>}

    <div className="pointer-events-none absolute inset-x-0 top-0 z-[1000] flex justify-center px-3 pt-[max(12px,env(safe-area-inset-top))]">
      <div className="pointer-events-auto flex max-w-full items-center gap-1 overflow-x-auto rounded-full border border-white/60 bg-white/95 p-1.5 shadow-[0_12px_40px_#10211640] backdrop-blur-xl">
        <div className="flex shrink-0 rounded-full bg-[#edf1e9] p-1">
          <button type="button" className={`rounded-full px-3 py-2 text-xs font-extrabold ${tileStyle === "roadmap" ? "bg-[#1d5a3c] text-white" : "text-[#425347]"}`} aria-pressed={tileStyle === "roadmap"} onClick={() => { setTileStyle("roadmap"); setPinConfirmed(false); }}>Map</button>
          <button type="button" className={`rounded-full px-3 py-2 text-xs font-extrabold ${tileStyle === "satellite" ? "bg-[#1d5a3c] text-white" : "text-[#425347]"}`} aria-pressed={tileStyle === "satellite"} onClick={() => setTileStyle("satellite")}>Satellite</button>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button type="button" className="grid h-9 w-9 place-items-center rounded-full text-lg font-bold text-[#20372a] hover:bg-[#edf1e9] disabled:opacity-40" aria-label="Zoom in" disabled={!map || locked} onClick={() => map?.setZoom((map.getZoom() ?? 15) + 1)}>+</button>
          <button type="button" className="grid h-9 w-9 place-items-center rounded-full text-lg font-bold text-[#20372a] hover:bg-[#edf1e9] disabled:opacity-40" aria-label="Zoom out" disabled={!map || locked} onClick={() => map?.setZoom((map.getZoom() ?? 15) - 1)}>−</button>
        </div>
        <span className="h-7 w-px shrink-0 bg-black/10" />
        <button type="button" className={`shrink-0 rounded-full px-3 py-2 text-xs font-extrabold ${locked ? "bg-[#eaf2df] text-[#1d5a3c]" : "bg-[#20372a] text-white"}`} aria-pressed={locked} onClick={() => { setLocked((value) => !value); setTool(null); setMessage(""); }}>
          {locked ? "🔒 Locked" : "🔓 Lock map"}
        </button>
        <button type="button" className={`shrink-0 rounded-full px-3 py-2 text-xs font-extrabold disabled:opacity-40 ${tool === "pin" ? "bg-[#e45b36] text-white" : "text-[#20372a] hover:bg-[#edf1e9]"}`} disabled={!locked} aria-pressed={tool === "pin"} onClick={() => { setTool("pin"); setSelectionMode("pin"); setPin(null); setPinConfirmed(false); setMessage(tileStyle === "satellite" ? "Tap your exact shop entrance." : "Switch to satellite view to confirm a pickup pin."); }}>
          Add pin
        </button>
        <button type="button" className={`shrink-0 rounded-full px-3 py-2 text-xs font-extrabold disabled:opacity-40 ${tool === "area" ? "bg-[#e45b36] text-white" : "text-[#20372a] hover:bg-[#edf1e9]"}`} disabled={!locked} aria-pressed={tool === "area"} onClick={() => { setTool("area"); setAreaStart(null); setSelectionMode("area"); setAreaBounds(null); setMessage(pinConfirmed ? "Tap two opposite corners of the operating area." : "Place and confirm a pickup pin on satellite view first."); }}>
          Draw area
        </button>
        <button type="button" className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-xl text-[#59675d] hover:bg-[#edf1e9]" aria-label="Close location map" onClick={onClose}>×</button>
      </div>
    </div>

    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[1000] flex justify-center px-3 pb-[max(14px,env(safe-area-inset-bottom))]">
      <div className="pointer-events-auto w-full max-w-xl rounded-3xl border border-white/60 bg-white/95 p-4 shadow-[0_12px_40px_#10211640] backdrop-blur-xl sm:p-5">
        <p className="text-sm font-extrabold text-[#20372a]">{instructions}</p>
        {message && <p className="mt-1 text-xs text-[#5b665d]" role="status">{message}</p>}
        {!pinConfirmed && <p className="mt-1 text-xs font-semibold text-[#a63e26]">Satellite pickup-pin confirmation is required before saving.</p>}
        <div className="mt-3 flex gap-2">
          <button type="button" className="flex-1 rounded-full border border-[#d6ded1] px-4 py-3 text-sm font-bold text-[#20372a]" onClick={onClose}>Cancel</button>
          <button type="button" className="flex-1 rounded-full bg-[#1d5a3c] px-4 py-3 text-sm font-extrabold text-white disabled:cursor-not-allowed disabled:opacity-40" disabled={!hasGoogleMapsKey || !locked || !pinConfirmed || tileStyle !== "satellite" || (selectionMode === "area" && !areaBounds)} onClick={confirmSelection}>
            Confirm location
          </button>
        </div>
        <p className="mt-2 text-center text-[10px] text-[#69756b]">Map data © Google Maps</p>
      </div>
    </div>
  </div>;
}
