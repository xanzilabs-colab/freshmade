"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useState } from "react";
import { useRealtimeRefresh } from "@/lib/realtime/use-realtime-refresh";
import { Loader } from "@/components/ui/loader";

type Stop = { lat: number; lng: number; landmark_note?: string | null; delivery_landmark?: string | null; contact_name?: string | null };
type Order = {
  id: string;
  number: number;
  status: string;
  vendors?: { business_name: string };
  pickup?: Stop | null;
  dropoff?: Stop | null;
};
type Board = { board?: Order[]; active?: Order[]; error?: string };

const DeliveryMapCanvas = dynamic(() => import("./driver-map-canvas"), {
  ssr: false,
  loading: () => <Loader size={72} label="Loading map…" className="fm-loader-map" />,
});

export function DriverMap() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/driver/board", { cache: "no-store" });
      const body = await response.json() as Board;
      if (!response.ok) throw new Error(body.error ?? "Could not load delivery locations.");
      setOrders([...(body.board ?? []), ...(body.active ?? [])]);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load delivery locations.");
    }
  }, []);

  useRealtimeRefresh({ channelName: "driver-map-orders", table: "orders", onChange: load, pollIntervalMs: 5000 });

  useEffect(() => {
    void load();
  }, [load]);

  const activeCount = orders.filter((order) => order.dropoff).length;
  return <main className="driver-main"><div className="driver-page">
    <h1 className="driver-h1">Delivery map</h1>
    <p className="driver-sub">Pickup points for available orders. Customer drop-offs appear only after you claim an order.</p>
    <section className="driver-section">
      <div className="driver-section-heading"><h2>Nearby orders</h2><span>{orders.length} locations</span></div>
      {error && <p role="alert" className="driver-notice driver-notice-error">{error}</p>}
      <DeliveryMapCanvas orders={orders} />
      <div className="driver-map-legend"><span><i className="driver-map-pickup" />Pickup</span><span><i className="driver-map-dropoff" />Customer drop-off ({activeCount})</span></div>
      <p className="driver-map-credit">Map data © TomTom · © OpenStreetMap.</p>
    </section>
  </div></main>;
}
