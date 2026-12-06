"use client";

import { useEffect, useState } from "react";

type Stop = { lat: number; lng: number; landmark_note?: string | null; delivery_landmark?: string | null; delivery_note?: string | null; contact_name?: string | null; contact_phone_e164?: string | null };
type Order = { id: string; number: number; status: string; total_cents: number; delivery_fee_cents?: number; ready_eta: string | null; pickupPin?: string | null; demoDeliveryPin?: string | null; vendors?: { business_name: string }; order_items: { name_snapshot: string; quantity: number }[]; pickup?: Stop | null; dropoff?: Stop | null };
export function DriverBoard() {
  const [board, setBoard] = useState<Order[]>([]);
  const [active, setActive] = useState<Order[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [onDuty, setOnDuty] = useState(false);
  const [isDemo, setIsDemo] = useState(false);
  const [locationError, setLocationError] = useState("");
  const reload = () => fetch("/api/driver/board", { cache: "no-store" }).then(async (response) => {
    const body = await response.json() as { board?: Order[]; active?: Order[]; isDemo?: boolean; error?: string };
    if (!response.ok) throw new Error(body.error ?? "Could not load delivery orders.");
    setBoard(body.board ?? []); setActive(body.active ?? []); setIsDemo(Boolean(body.isDemo)); setError("");
  }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load the board."));
  useEffect(() => {
    void reload();
    void fetch("/api/driver/profile").then((response) => response.json()).then((body: { profile?: { is_on_duty?: boolean; is_demo?: boolean } }) => {
      setOnDuty(Boolean(body.profile?.is_on_duty));
      setIsDemo(Boolean(body.profile?.is_demo));
    }).catch(() => undefined);
    const timer = setInterval(() => { void reload(); }, 10000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!onDuty || isDemo) return;
    const sendLocation = () => navigator.geolocation.getCurrentPosition(async ({ coords }) => {
      if (coords.accuracy > 100) return;
      const response = await fetch("/api/driver/ping", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy }) });
      if (!response.ok) setLocationError("Location update failed. Check your connection.");
      else setLocationError("");
    }, () => setLocationError("Location permission is off. Turn it on to receive delivery offers."), { enableHighAccuracy: true, maximumAge: 10000, timeout: 10000 });
    if (!navigator.geolocation) { setLocationError("This device does not support location sharing."); return; }
    sendLocation();
    const timer = window.setInterval(sendLocation, 20000);
    return () => window.clearInterval(timer);
  }, [onDuty, isDemo]);
  async function toggleDuty() {
    const response = await fetch("/api/driver/profile", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ is_on_duty: !onDuty }) });
    const body = await response.json() as { error?: string; profile?: { is_on_duty: boolean } };
    if (!response.ok) setError(body.error ?? "Could not update duty status.");
    else { setOnDuty(Boolean(body.profile?.is_on_duty)); setLocationError(""); }
  }
  async function claim(orderId: string) {
    setBusy(orderId);
    const response = await fetch("/api/driver/board", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderId }) });
    const body = await response.json() as { error?: string };
    if (!response.ok) setError(body.error ?? "Could not claim this order.");
    else { if ("vibrate" in navigator) navigator.vibrate(40); await reload(); }
    setBusy("");
  }
  return <main className="mx-auto max-w-3xl px-4 py-6"><div className="flex items-center justify-between gap-4"><div><h1 className="text-3xl font-black">Delivery board</h1><p className="mt-1 text-[var(--text-2)]">Claim a delivery when you are ready to collect it.</p></div><button className={`btn ${onDuty ? "btn-primary" : "btn-secondary"}`} onClick={() => void toggleDuty()}>{onDuty ? "On duty" : "Off duty"}</button></div>{isDemo && <p className="mt-4 rounded-xl bg-[var(--warn-bg)] p-3 text-sm text-[var(--warn)]">Demo driver: all deliveries, history, and earnings below are fictional. Demo jobs are isolated from real driver offers. GPS sharing, customer notifications, and real payouts are disabled.</p>}{locationError && <p className="mt-4 rounded-xl bg-[var(--warn-bg)] p-3 text-sm text-[var(--warn)]">{locationError}</p>}{error && <p role="alert" className="mt-4 rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]">{error}</p>}
    {active.length > 0 && <section className="mt-6"><h2 className="mb-3 text-xl font-extrabold">Your deliveries · {active.length}</h2><div className="space-y-3">{active.map((order) => <DriverOrder key={order.id} order={order} reload={reload} />)}</div></section>}
    <section className="mt-7"><h2 className="mb-3 text-xl font-extrabold">Available orders · {board.length}</h2>{board.length ? <div className="space-y-3">{board.map((order) => <article key={order.id} className="card p-5"><div className="flex items-start justify-between gap-3"><div><p className="text-sm font-bold text-[var(--primary-700)]">{order.vendors?.business_name}</p><h3 className="mt-1 text-lg font-extrabold">Order #{order.number}</h3></div><span className={`rounded-full px-3 py-1 text-sm font-bold ${order.status === "ready" ? "bg-[var(--success-bg)] text-[var(--success)]" : "bg-[var(--warn-bg)] text-[var(--warn)]"}`}>{order.status === "ready" ? "✅ Ready" : "⏱ Preparing"}</span></div>{order.pickup && <MapLink stop={order.pickup} label="Navigate to pickup" />}<ul className="my-4 space-y-1 text-sm">{order.order_items.map((item, index) => <li key={`${item.name_snapshot}-${index}`}>{item.quantity} × {item.name_snapshot}</li>)}</ul><button className="btn w-full bg-[var(--accent-500)] text-lg font-extrabold text-gray-950" disabled={busy === order.id} onClick={() => void claim(order.id)}>{busy === order.id ? "Claiming…" : "Claim delivery"}</button></article>)}</div> : <p className="card p-5 text-[var(--text-2)]">No unassigned deliveries right now. Check back soon.</p>}</section>
  </main>;
}

function MapLink({ stop, label }: { stop: Stop; label: string }) {
  return <a className="mt-3 inline-flex text-sm font-bold text-[var(--primary-700)] underline" href={`geo:${stop.lat},${stop.lng}?q=${stop.lat},${stop.lng}`}>{label} ↗ <span className="ml-2 font-normal text-[var(--text-2)]">{stop.lat.toFixed(5)}, {stop.lng.toFixed(5)}</span></a>;
}

function DriverOrder({ order, reload }: { order: Order; reload: () => Promise<void> }) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [keypadOpen, setKeypadOpen] = useState(false);
  async function act(action: string) {
    const response = await fetch(`/api/driver/orders/${order.id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, pin }) });
    const body = await response.json() as { error?: string };
    if (!response.ok) setError(body.error ?? "Could not update delivery.");
    else await reload();
  }
  return <article className="card border-l-4 border-l-[var(--primary-600)] p-5">
    <h3 className="font-extrabold">{order.vendors?.business_name} · #{order.number}</h3>
    <p className="mt-1 text-sm capitalize text-[var(--text-2)]">{order.status.replaceAll("_", " ")}</p>
    {order.demoDeliveryPin && <p className="mt-3 rounded-lg bg-[var(--warn-bg)] p-3 text-sm text-[var(--warn)]">Demo customer handover code: <strong className="font-mono">{order.demoDeliveryPin}</strong></p>}
    {order.pickup && <section className="mt-3 rounded-xl bg-[var(--bg)] p-3"><p className="text-sm font-bold">Pickup</p>{order.pickup.landmark_note && <p className="mt-1 text-sm">{order.pickup.landmark_note}</p>}<MapLink stop={order.pickup} label="Navigate to pickup" /></section>}
    {order.status === "ready" && order.pickupPin && <section className="mt-3 rounded-xl border-2 border-[var(--primary-600)] bg-[var(--primary-50)] p-3 text-center"><p className="text-xs font-bold">PICKUP CODE · show this to the vendor</p><p className="font-mono text-3xl font-extrabold tracking-widest">{order.pickupPin.slice(0, 3)} {order.pickupPin.slice(3)}</p></section>}
    {order.dropoff && <section className="mt-3 rounded-xl bg-[var(--bg)] p-3">
      <p className="text-sm font-bold">Deliver to {order.dropoff.contact_name}</p>
      <p className="mt-1 text-sm">{order.dropoff.delivery_landmark}</p>
      {order.dropoff.delivery_note && <p className="mt-1 text-sm text-[var(--text-2)]">{order.dropoff.delivery_note}</p>}
      {!order.demoDeliveryPin && order.dropoff.contact_phone_e164 && <a className="mt-2 block text-sm font-bold underline" href={`tel:${order.dropoff.contact_phone_e164}`}>Call customer</a>}
      <MapLink stop={order.dropoff} label="Navigate to customer" />
    </section>}
    {order.status === "preparing" && <p className="mt-3 text-sm">The vendor is preparing the order. The pickup code appears when it is ready.</p>}
    {order.status === "ready" && <button className="btn btn-primary mt-3 w-full" onClick={() => void act("picked_up")}>Picked up</button>}
    {order.status === "picked_up" && <button className="btn btn-primary mt-3 w-full" onClick={() => void act("on_the_way")}>On my way</button>}
    {order.status === "out_for_delivery" && <>
      <button className="btn btn-primary mt-3 w-full" onClick={() => setKeypadOpen(true)}>Delivered · enter customer code</button>
      {keypadOpen && <section className="fixed inset-0 z-50 grid place-items-end bg-black/40"><div className="w-full max-w-[480px] rounded-t-3xl bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]"><h2 className="text-lg font-bold">Ask the customer for their delivery code</h2><p className="my-3 text-center font-mono text-3xl tracking-[.3em]">{pin.padEnd(6, "•")}</p><div className="grid grid-cols-3 gap-2">{["1","2","3","4","5","6","7","8","9","⌫","0","✓"].map((key) => <button key={key} className="h-14 rounded-xl border border-[var(--line)] text-xl font-bold" onClick={() => key === "⌫" ? setPin((value) => value.slice(0, -1)) : key === "✓" ? void act("delivered") : setPin((value) => value.length < 6 ? value + key : value)}>{key}</button>)}</div><button className="btn btn-secondary mt-3 w-full" onClick={() => setKeypadOpen(false)}>Cancel</button></div></section>}
    </>}
    {error && <p role="alert" className="mt-3 text-sm text-[var(--danger)]">{error}</p>}
  </article>;
}
