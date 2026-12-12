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

const pickupIcon = L.divIcon({ className: "", html: '<div style="background:#71a43f;color:white;border:3px solid white;border-radius:50%;width:30px;height:30px;display:grid;place-items:center;font-weight:800;box-shadow:0 2px 8px #0005">P</div>', iconSize: [30, 30], iconAnchor: [15, 15] });
const dropoffIcon = L.divIcon({ className: "", html: '<div style="background:#c8532b;color:white;border:3px solid white;border-radius:50%;width:30px;height:30px;display:grid;place-items:center;font-weight:800;box-shadow:0 2px 8px #0005">D</div>', iconSize: [30, 30], iconAnchor: [15, 15] });
const DEFAULT_CENTER: [number, number] = [-24.2, 29.5];
const MAP_TILES = "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png";
const MAP_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>';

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

  return <MapContainer center={center} zoom={12} maxZoom={22} scrollWheelZoom className="driver-map-canvas">
    <TileLayer attribution={MAP_ATTRIBUTION} url={MAP_TILES} maxNativeZoom={19} maxZoom={22} />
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
