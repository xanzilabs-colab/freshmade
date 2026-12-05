"use client";

import { MapContainer, Marker, Popup, TileLayer, useMap } from "react-leaflet";
import L from "leaflet";
import { useEffect } from "react";

type Stop = { lat: number; lng: number; landmark_note?: string | null; delivery_landmark?: string | null; contact_name?: string | null };
type Order = {
  id: string;
  number: number;
  status: string;
  vendors?: { business_name: string };
  pickup?: Stop | null;
  dropoff?: Stop | null;
};

const pickupIcon = L.divIcon({ className: "", html: '<div style="background:#166534;color:white;border:2px solid white;border-radius:50%;width:32px;height:32px;display:grid;place-items:center;font-weight:800;box-shadow:0 1px 5px #0008">P</div>', iconSize: [32, 32], iconAnchor: [16, 16] });
const dropoffIcon = L.divIcon({ className: "", html: '<div style="background:#b91c1c;color:white;border:2px solid white;border-radius:50%;width:32px;height:32px;display:grid;place-items:center;font-weight:800;box-shadow:0 1px 5px #0008">D</div>', iconSize: [32, 32], iconAnchor: [16, 16] });
const DEFAULT_CENTER: [number, number] = [-24.2, 29.5];

function FitOrders({ orders }: { orders: Order[] }) {
  const map = useMap();
  useEffect(() => {
    const points = orders.flatMap((order) => [
      ...(order.pickup ? [[order.pickup.lat, order.pickup.lng] as [number, number]] : []),
      ...(order.dropoff ? [[order.dropoff.lat, order.dropoff.lng] as [number, number]] : []),
    ]);
    if (points.length === 1) map.setView(points[0], 14);
    else if (points.length > 1) map.fitBounds(points, { padding: [32, 32], maxZoom: 14 });
  }, [map, orders]);
  return null;
}

export default function DriverMapCanvas({ orders }: { orders: Order[] }) {
  const points = orders.flatMap((order) => order.pickup ? [[order.pickup.lat, order.pickup.lng] as [number, number]] : []);
  const center = points[0] ?? DEFAULT_CENTER;

  return <MapContainer center={center} zoom={12} scrollWheelZoom className="h-[65vh] min-h-96 w-full">
    <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
    <FitOrders orders={orders} />
    {orders.map((order) => <span key={order.id}>
      {order.pickup && <Marker position={[order.pickup.lat, order.pickup.lng]} icon={pickupIcon}>
        <Popup><strong>Pickup · #{order.number}</strong><br />{order.vendors?.business_name}<br />{order.pickup.landmark_note}</Popup>
      </Marker>}
      {order.dropoff && <Marker position={[order.dropoff.lat, order.dropoff.lng]} icon={dropoffIcon}>
        <Popup><strong>Drop-off · #{order.number}</strong><br />{order.dropoff.contact_name}<br />{order.dropoff.delivery_landmark}</Popup>
      </Marker>}
    </span>)}
  </MapContainer>;
}
