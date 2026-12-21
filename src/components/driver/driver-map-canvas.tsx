"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { TomTomMapCanvas } from "@/components/maps/tomtom-map-canvas";
import { isTomTomAvailable, route, type MapPoint, type TomTomMapHandle, type TomTomRouteResult } from "@/lib/maps/tomtom";
import { formatOrderNumber } from "@/lib/order-number";

type Stop = { lat: number; lng: number; landmark_note?: string | null; delivery_landmark?: string | null; contact_name?: string | null };
type Order = {
  id: string;
  number: number;
  service_number?: string | null;
  status: string;
  vendors?: { business_name: string };
  pickup?: Stop | null;
  dropoff?: Stop | null;
};
type SelectedStop = { order: Order; kind: "pickup" | "dropoff"; point: Stop };

export default function DriverMapCanvas({ orders }: { orders: Order[] }) {
  const [map, setMap] = useState<TomTomMapHandle | null>(null);
  const [mapError, setMapError] = useState("");
  const [selectedStop, setSelectedStop] = useState<SelectedStop | null>(null);
  const [routeInfo, setRouteInfo] = useState<TomTomRouteResult | null>(null);
  const [routeError, setRouteError] = useState("");
  const points = useMemo(() => orders.flatMap((order) => [
    ...(order.pickup ? [{ order, kind: "pickup" as const, point: order.pickup }] : []),
    ...(order.dropoff ? [{ order, kind: "dropoff" as const, point: order.dropoff }] : []),
  ]), [orders]);
  const distinctPoints = useMemo(() => {
    const seen = new Set<string>();
    return points.filter(({ point }) => {
      const key = `${point.lat.toFixed(5)},${point.lng.toFixed(5)}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).map(({ point }) => point);
  }, [points]);
  const center: MapPoint | null = distinctPoints[0] ?? null;
  const hasMap = isTomTomAvailable() && !mapError && center !== null;
  const onMapReady = useCallback((instance: TomTomMapHandle) => setMap(instance), []);

  useEffect(() => {
    if (!map || !distinctPoints.length) return;
    if (distinctPoints.length === 1) {
      map.setCenter(distinctPoints[0], 14);
      return;
    }
    const latitudes = distinctPoints.map(({ lat }) => lat);
    const longitudes = distinctPoints.map(({ lng }) => lng);
    const south = Math.min(...latitudes);
    const north = Math.max(...latitudes);
    const west = Math.min(...longitudes);
    const east = Math.max(...longitudes);
    const padding = 0.002;
    map.fitBounds({
      south: south === north ? south - padding : south,
      north: south === north ? north + padding : north,
      west: west === east ? west - padding : west,
      east: west === east ? east + padding : east,
    });
  }, [distinctPoints, map]);

  useEffect(() => {
    if (!map) return;
    const removeMarkers = points.map(({ order, kind, point }) =>
      map.addMarker(
        point,
        kind === "pickup" ? "P" : "D",
        `${kind === "pickup" ? "Pickup" : "Drop-off"} · #${formatOrderNumber(order)}`,
        () => setSelectedStop({ order, kind, point }),
      ),
    );
    return () => removeMarkers.forEach((remove) => remove());
  }, [map, points]);

  useEffect(() => {
    map?.setRoute(null);
    setRouteInfo(null);
    setRouteError("");
    const pickup = selectedStop?.order.pickup;
    const dropoff = selectedStop?.order.dropoff;
    if (!map || !pickup || !dropoff) return;

    let active = true;
    void route(
      { lat: pickup.lat, lng: pickup.lng },
      { lat: dropoff.lat, lng: dropoff.lng },
      setRouteError,
    ).then((result) => {
      if (!active) return;
      setRouteInfo(result);
      map.setRoute(result?.coordinates ?? null);
    });
    return () => {
      active = false;
      map.setRoute(null);
    };
  }, [map, selectedStop]);

  if (!center) {
    return <div className="driver-map-canvas grid place-items-center text-center" role="status">No pickup or delivery locations are available for this map yet.</div>;
  }
  if (!hasMap) {
    return <div className="driver-map-canvas grid place-items-center p-6 text-center" role="status">{mapError || "TomTom maps are unavailable. Order details and manual navigation remain available."}</div>;
  }

  return <div className="relative">
    <TomTomMapCanvas
      className="driver-map-canvas"
      center={center}
      zoom={12}
      onReady={onMapReady}
      onError={setMapError}
    />
    {selectedStop && <div className="absolute bottom-4 left-4 z-10 max-w-[calc(100%-2rem)] rounded-2xl bg-white/95 p-4 text-sm shadow-lg">
      <strong>{selectedStop.kind === "pickup" ? "Pickup" : "Drop-off"} · #{formatOrderNumber(selectedStop.order)}</strong>
      <p>{selectedStop.kind === "pickup"
        ? <>{selectedStop.order.vendors?.business_name}<br />{selectedStop.point.landmark_note}</>
        : <>{selectedStop.point.contact_name}<br />{selectedStop.point.delivery_landmark}</>}</p>
      {routeInfo && <p>Route: {routeInfo.distanceKm.toFixed(1)} km · about {routeInfo.durationMinutes} min</p>}
      {routeError && <p role="status">{routeError}</p>}
      <button type="button" className="mt-2 font-bold underline" onClick={() => setSelectedStop(null)}>Close</button>
    </div>}
  </div>;
}
