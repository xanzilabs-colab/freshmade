"use client";

import L from "leaflet";
import { useCallback, useEffect, useState } from "react";
import { CircleMarker, MapContainer, Rectangle, TileLayer, useMap, useMapEvents } from "react-leaflet";

export type MapPoint = { lat: number; lng: number };
export type MapBounds = { south: number; west: number; north: number; east: number };
export type MapSelection =
  | { mode: "pin"; lat: number; lng: number }
  | { mode: "area"; lat: number; lng: number; areaBounds: MapBounds };

type Props = {
  initialCenter: MapPoint;
  initialPin: MapPoint | null;
  initialAreaBounds: MapBounds | null;
  onClose: () => void;
  onConfirm: (selection: MapSelection) => void;
};

type MapTool = "pin" | "area" | null;
type TileStyle = "street" | "satellite";

const STREET_TILES = "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png";
const SATELLITE_TILES = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
const STREET_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>';
const SATELLITE_ATTRIBUTION = "Tiles &copy; Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community";

function boundsForLeaflet(bounds: MapBounds): [[number, number], [number, number]] {
  return [[bounds.south, bounds.west], [bounds.north, bounds.east]];
}

function centerOfBounds(bounds: MapBounds): MapPoint {
  return { lat: (bounds.south + bounds.north) / 2, lng: (bounds.west + bounds.east) / 2 };
}

function MapController({ locked, onReady }: { locked: boolean; onReady: (map: L.Map) => void }) {
  const map = useMap();

  useEffect(() => onReady(map), [map, onReady]);
  useEffect(() => {
    const handlers = [map.dragging, map.touchZoom, map.scrollWheelZoom, map.doubleClickZoom, map.boxZoom, map.keyboard];
    for (const handler of handlers) {
      if (locked) handler.disable();
      else handler.enable();
    }
  }, [locked, map]);

  return null;
}

function InitialView({ center, bounds }: { center: MapPoint; bounds: MapBounds | null }) {
  const map = useMap();

  useEffect(() => {
    if (bounds) map.fitBounds(boundsForLeaflet(bounds), { padding: [72, 72], maxZoom: 17 });
    else map.setView([center.lat, center.lng], 15);
  }, [bounds, center.lat, center.lng, map]);

  return null;
}

function PinPlacement({ enabled, onPlace }: { enabled: boolean; onPlace: (point: MapPoint) => void }) {
  useMapEvents({
    click(event) {
      if (enabled) onPlace({ lat: event.latlng.lat, lng: event.latlng.lng });
    },
  });
  return null;
}

function DrawArea({ enabled, onComplete, onError }: {
  enabled: boolean;
  onComplete: (bounds: MapBounds) => void;
  onError: (message: string) => void;
}) {
  const map = useMap();
  const [preview, setPreview] = useState<MapBounds | null>(null);

  useEffect(() => {
    if (!enabled) {
      setPreview(null);
      return;
    }

    const container = map.getContainer();
    const originalTouchAction = container.style.touchAction;
    const originalCursor = container.style.cursor;
    container.style.touchAction = "none";
    container.style.cursor = "crosshair";
    let start: L.LatLng | null = null;
    let startPoint: L.Point | null = null;
    let pointerId: number | null = null;

    const toLatLng = (event: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      return map.containerPointToLatLng(L.point(event.clientX - rect.left, event.clientY - rect.top));
    };
    const toBounds = (first: L.LatLng, second: L.LatLng): MapBounds => ({
      south: Math.min(first.lat, second.lat),
      west: Math.min(first.lng, second.lng),
      north: Math.max(first.lat, second.lat),
      east: Math.max(first.lng, second.lng),
    });
    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType === "mouse" && event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      start = toLatLng(event);
      startPoint = map.latLngToContainerPoint(start);
      pointerId = event.pointerId;
      container.setPointerCapture(pointerId);
      setPreview(null);
    };
    const onPointerMove = (event: PointerEvent) => {
      if (!start) return;
      event.preventDefault();
      event.stopPropagation();
      setPreview(toBounds(start, toLatLng(event)));
    };
    const onPointerUp = (event: PointerEvent) => {
      if (!start || !startPoint) return;
      event.preventDefault();
      event.stopPropagation();
      const end = toLatLng(event);
      const endPoint = map.latLngToContainerPoint(end);
      const bounds = toBounds(start, end);
      if (startPoint.distanceTo(endPoint) < 12 || bounds.south === bounds.north || bounds.west === bounds.east) {
        setPreview(null);
        onError("Drag across the map to draw a larger operating area.");
      } else {
        setPreview(null);
        onComplete(bounds);
      }
      start = null;
      startPoint = null;
      pointerId = null;
    };
    const onPointerCancel = () => {
      start = null;
      startPoint = null;
      pointerId = null;
      setPreview(null);
    };

    container.addEventListener("pointerdown", onPointerDown);
    container.addEventListener("pointermove", onPointerMove);
    container.addEventListener("pointerup", onPointerUp);
    container.addEventListener("pointercancel", onPointerCancel);
    return () => {
      container.removeEventListener("pointerdown", onPointerDown);
      container.removeEventListener("pointermove", onPointerMove);
      container.removeEventListener("pointerup", onPointerUp);
      container.removeEventListener("pointercancel", onPointerCancel);
      if (pointerId !== null && container.hasPointerCapture(pointerId)) container.releasePointerCapture(pointerId);
      container.style.touchAction = originalTouchAction;
      container.style.cursor = originalCursor;
    };
  }, [enabled, map, onComplete, onError]);

  return preview
    ? <Rectangle bounds={boundsForLeaflet(preview)} pathOptions={{ color: "#e45b36", weight: 3, fillColor: "#e45b36", fillOpacity: 0.18, dashArray: "7 5" }} interactive={false} />
    : null;
}

function SelectionOverlay({ pin, areaBounds }: { pin: MapPoint | null; areaBounds: MapBounds | null }) {
  if (areaBounds) {
    const center = centerOfBounds(areaBounds);
    return <>
      <Rectangle bounds={boundsForLeaflet(areaBounds)} pathOptions={{ color: "#1d5a3c", weight: 3, fillColor: "#8ebf72", fillOpacity: 0.22 }} />
      <CircleMarker center={[center.lat, center.lng]} radius={7} pathOptions={{ color: "#fff", weight: 3, fillColor: "#1d5a3c", fillOpacity: 1 }} />
    </>;
  }
  return pin
    ? <CircleMarker center={[pin.lat, pin.lng]} radius={9} pathOptions={{ color: "#fff", weight: 3, fillColor: "#e45b36", fillOpacity: 1 }} />
    : null;
}

export default function VendorLocationMapPicker({ initialCenter, initialPin, initialAreaBounds, onClose, onConfirm }: Props) {
  const [map, setMap] = useState<L.Map | null>(null);
  const [tileStyle, setTileStyle] = useState<TileStyle>("street");
  const [locked, setLocked] = useState(false);
  const [tool, setTool] = useState<MapTool>(null);
  const [pin, setPin] = useState<MapPoint | null>(initialPin);
  const [areaBounds, setAreaBounds] = useState<MapBounds | null>(initialAreaBounds);
  const [selectionMode, setSelectionMode] = useState<"pin" | "area" | null>(initialAreaBounds ? "area" : initialPin ? "pin" : null);
  const [message, setMessage] = useState("");
  const onMapReady = useCallback((instance: L.Map) => setMap(instance), []);
  const onDrawComplete = useCallback((bounds: MapBounds) => {
    setAreaBounds(bounds);
    setPin(null);
    setSelectionMode("area");
    setMessage("Area selected. Confirm to save it.");
  }, []);
  const onDrawError = useCallback((error: string) => setMessage(error), []);
  const placePin = useCallback((point: MapPoint) => {
    setPin(point);
    setAreaBounds(null);
    setSelectionMode("pin");
    setMessage("Pin placed. Confirm to save this location.");
  }, []);

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);

  const instructions = !locked
    ? "Move and zoom the map to your shop. Lock it when you’re ready to choose a pin or area."
    : tool === "pin"
      ? "Tap or click the map to place your pickup pin."
      : tool === "area"
        ? "Drag over the map to draw a box around your operating area."
        : "Map locked. Choose Add pin or Draw area.";

  function confirmSelection() {
    if (!locked || !selectionMode) return;
    if (selectionMode === "area" && areaBounds) {
      const center = centerOfBounds(areaBounds);
      onConfirm({ mode: "area", ...center, areaBounds });
    } else if (selectionMode === "pin" && pin) {
      onConfirm({ mode: "pin", ...pin });
    }
  }

  return <div className="fixed inset-0 z-[100] bg-[#18251c]" role="dialog" aria-modal="true" aria-label="Choose your shop location">
    <MapContainer
      center={[initialCenter.lat, initialCenter.lng]}
      zoom={15}
      maxZoom={22}
      zoomControl={false}
      scrollWheelZoom
      touchZoom
      className="absolute inset-0 h-full w-full"
    >
      <TileLayer
        key={tileStyle}
        url={tileStyle === "street" ? STREET_TILES : SATELLITE_TILES}
        attribution={tileStyle === "street" ? STREET_ATTRIBUTION : SATELLITE_ATTRIBUTION}
        maxNativeZoom={19}
        maxZoom={22}
      />
      <MapController locked={locked} onReady={onMapReady} />
      <InitialView center={initialCenter} bounds={initialAreaBounds} />
      <PinPlacement enabled={locked && tool === "pin"} onPlace={placePin} />
      <DrawArea enabled={locked && tool === "area"} onComplete={onDrawComplete} onError={onDrawError} />
      <SelectionOverlay pin={pin} areaBounds={areaBounds} />
    </MapContainer>

    <div className="pointer-events-none absolute inset-x-0 top-0 z-[1000] flex justify-center px-3 pt-[max(12px,env(safe-area-inset-top))]">
      <div className="pointer-events-auto flex max-w-full items-center gap-1 overflow-x-auto rounded-full border border-white/60 bg-white/95 p-1.5 shadow-[0_12px_40px_#10211640] backdrop-blur-xl">
        <div className="flex shrink-0 rounded-full bg-[#edf1e9] p-1">
          <button type="button" className={`rounded-full px-3 py-2 text-xs font-extrabold ${tileStyle === "street" ? "bg-[#1d5a3c] text-white" : "text-[#425347]"}`} aria-pressed={tileStyle === "street"} onClick={() => setTileStyle("street")}>Map</button>
          <button type="button" className={`rounded-full px-3 py-2 text-xs font-extrabold ${tileStyle === "satellite" ? "bg-[#1d5a3c] text-white" : "text-[#425347]"}`} aria-pressed={tileStyle === "satellite"} onClick={() => setTileStyle("satellite")}>Satellite</button>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button type="button" className="grid h-9 w-9 place-items-center rounded-full text-lg font-bold text-[#20372a] hover:bg-[#edf1e9] disabled:opacity-40" aria-label="Zoom in" disabled={!map || locked} onClick={() => map?.zoomIn()}>+</button>
          <button type="button" className="grid h-9 w-9 place-items-center rounded-full text-lg font-bold text-[#20372a] hover:bg-[#edf1e9] disabled:opacity-40" aria-label="Zoom out" disabled={!map || locked} onClick={() => map?.zoomOut()}>−</button>
        </div>
        <span className="h-7 w-px shrink-0 bg-black/10" />
        <button type="button" className={`shrink-0 rounded-full px-3 py-2 text-xs font-extrabold ${locked ? "bg-[#eaf2df] text-[#1d5a3c]" : "bg-[#20372a] text-white"}`} aria-pressed={locked} onClick={() => { setLocked((value) => !value); setTool(null); setMessage(""); }}>
          {locked ? "🔒 Locked" : "🔓 Lock map"}
        </button>
        <button type="button" className={`shrink-0 rounded-full px-3 py-2 text-xs font-extrabold disabled:opacity-40 ${tool === "pin" ? "bg-[#e45b36] text-white" : "text-[#20372a] hover:bg-[#edf1e9]"}`} disabled={!locked} aria-pressed={tool === "pin"} onClick={() => { setTool("pin"); setSelectionMode("pin"); setPin(null); setAreaBounds(null); setMessage("Tap the map to place your pin."); }}>
          Add pin
        </button>
        <button type="button" className={`shrink-0 rounded-full px-3 py-2 text-xs font-extrabold disabled:opacity-40 ${tool === "area" ? "bg-[#e45b36] text-white" : "text-[#20372a] hover:bg-[#edf1e9]"}`} disabled={!locked} aria-pressed={tool === "area"} onClick={() => { setTool("area"); setSelectionMode("area"); setPin(null); setAreaBounds(null); setMessage("Drag over the map to draw your operating area."); }}>
          Draw area
        </button>
        <button type="button" className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-xl text-[#59675d] hover:bg-[#edf1e9]" aria-label="Close location map" onClick={onClose}>×</button>
      </div>
    </div>

    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[1000] flex justify-center px-3 pb-[max(14px,env(safe-area-inset-bottom))]">
      <div className="pointer-events-auto w-full max-w-xl rounded-3xl border border-white/60 bg-white/95 p-4 shadow-[0_12px_40px_#10211640] backdrop-blur-xl sm:p-5">
        <p className="text-sm font-extrabold text-[#20372a]">{instructions}</p>
        {message && <p className="mt-1 text-xs text-[#5b665d]" role="status">{message}</p>}
        <div className="mt-3 flex gap-2">
          <button type="button" className="flex-1 rounded-full border border-[#d6ded1] px-4 py-3 text-sm font-bold text-[#20372a]" onClick={onClose}>Cancel</button>
          <button type="button" className="flex-1 rounded-full bg-[#1d5a3c] px-4 py-3 text-sm font-extrabold text-white disabled:cursor-not-allowed disabled:opacity-40" disabled={!locked || !selectionMode || (selectionMode === "pin" && !pin) || (selectionMode === "area" && !areaBounds)} onClick={confirmSelection}>
            Confirm location
          </button>
        </div>
        <p className="mt-2 text-center text-[10px] text-[#69756b]">Map data © OpenStreetMap contributors · CARTO · Satellite imagery © Esri</p>
      </div>
    </div>
  </div>;
}
