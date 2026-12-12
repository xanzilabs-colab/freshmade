"use client";

import { InfoWindow, Map, Marker, useMap } from "@vis.gl/react-google-maps";
import { useEffect, useState } from "react";

type Stop = { lat: number; lng: number; landmark_note?: string | null; delivery_landmark?: string | null; contact_name?: string | null };
type Order = {
  id: string;
  number: number;
  status: string;
  vendors?: { business_name: string };
  pickup?: Stop | null;
  dropoff?: Stop | null;
};
type SelectedStop = { order: Order; kind: "pickup" | "dropoff"; point: Stop };

const DEFAULT_CENTER = { lat: -24.2, lng: 29.5 };
const hasGoogleMapsKey = Boolean(process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY?.trim());

function FitOrders({ orders }: { orders: Order[] }) {
  const map = useMap();
  useEffect(() => {
    if (!map) return;
    const points = orders.flatMap((order) => [
      ...(order.pickup ? [order.pickup] : []),
      ...(order.dropoff ? [order.dropoff] : []),
    ]);
    if (points.length === 1) {
      map.setCenter({ lat: points[0].lat, lng: points[0].lng });
      map.setZoom(14);
    } else if (points.length > 1) {
      const bounds = new google.maps.LatLngBounds();
      points.forEach((point) => bounds.extend({ lat: point.lat, lng: point.lng }));
      map.fitBounds(bounds, 32);
    }
  }, [map, orders]);
  return null;
}

export default function DriverMapCanvas({ orders }: { orders: Order[] }) {
  const pickupPoints = orders.flatMap((order) => order.pickup ? [order.pickup] : []);
  const center = pickupPoints[0] ?? DEFAULT_CENTER;
  const [selectedStop, setSelectedStop] = useState<SelectedStop | null>(null);

  if (!hasGoogleMapsKey) {
    return <div className="driver-map-canvas grid place-items-center" role="alert">Google Maps is not configured for this deployment.</div>;
  }

  return <Map
    className="driver-map-canvas"
    defaultCenter={center}
    defaultZoom={12}
    maxZoom={21}
    gestureHandling="greedy"
    disableDefaultUI
  >
    <FitOrders orders={orders} />
    {orders.map((order) => <span key={order.id}>
      {order.pickup && <Marker
        position={{ lat: order.pickup.lat, lng: order.pickup.lng }}
        title={`Pickup · #${order.number}`}
        label={{ text: "P", color: "#fff", fontWeight: "700" }}
        onClick={() => setSelectedStop({ order, kind: "pickup", point: order.pickup! })}
      />}
      {order.dropoff && <Marker
        position={{ lat: order.dropoff.lat, lng: order.dropoff.lng }}
        title={`Drop-off · #${order.number}`}
        label={{ text: "D", color: "#fff", fontWeight: "700" }}
        onClick={() => setSelectedStop({ order, kind: "dropoff", point: order.dropoff! })}
      />}
    </span>)}
    {selectedStop && <InfoWindow
      position={{ lat: selectedStop.point.lat, lng: selectedStop.point.lng }}
      onCloseClick={() => setSelectedStop(null)}
    >
      <div>
        <strong>{selectedStop.kind === "pickup" ? "Pickup" : "Drop-off"} · #{selectedStop.order.number}</strong><br />
        {selectedStop.kind === "pickup"
          ? <>{selectedStop.order.vendors?.business_name}<br />{selectedStop.point.landmark_note}</>
          : <>{selectedStop.point.contact_name}<br />{selectedStop.point.delivery_landmark}</>}
      </div>
    </InfoWindow>}
  </Map>;
}
