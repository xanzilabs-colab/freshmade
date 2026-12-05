"use client";

import dynamic from "next/dynamic";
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
type Board = { board?: Order[]; active?: Order[]; error?: string };

const DeliveryMapCanvas = dynamic(() => import("./driver-map-canvas"), {
  ssr: false,
  loading: () => <div className="skeleton h-[65vh] min-h-96 w-full" aria-label="Loading map" />,
});

export function DriverMap() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const response = await fetch("/api/driver/board", { cache: "no-store" });
        const body = await response.json() as Board;
        if (!response.ok) throw new Error(body.error ?? "Could not load delivery locations.");
        if (active) {
          setOrders([...(body.board ?? []), ...(body.active ?? [])]);
          setError("");
        }
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : "Could not load delivery locations.");
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), 15000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  return <main className="mx-auto max-w-5xl px-4 py-6">
    <h1 className="text-3xl font-black">Delivery map</h1>
    <p className="mt-1 text-[var(--text-2)]">Pickup points for available orders. Customer drop-offs appear only after you claim an order.</p>
    {error && <p role="alert" className="mt-4 rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]">{error}</p>}
    <div className="mt-5 overflow-hidden rounded-2xl border border-[var(--line)]">
      <DeliveryMapCanvas orders={orders} />
    </div>
    <p className="mt-3 text-xs text-[var(--text-2)]">Map data © OpenStreetMap contributors.</p>
  </main>;
}
