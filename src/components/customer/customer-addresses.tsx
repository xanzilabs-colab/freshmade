"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type Address = {
  id: string;
  label: string;
  lat: number;
  lng: number;
  landmark: string | null;
  note: string | null;
  is_default: boolean;
};

export function CustomerAddresses() {
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [label, setLabel] = useState("");
  const [landmark, setLandmark] = useState("");
  const [note, setNote] = useState("");
  const [point, setPoint] = useState<{ lat: number; lng: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function load() {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/account/addresses");
      const result = await response.json() as { addresses?: Address[]; error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not load saved addresses.");
      setAddresses(result.addresses ?? []);
      const preferred = (result.addresses ?? []).find((address) => address.is_default);
      if (preferred) {
        try { localStorage.setItem("freshamade-location", JSON.stringify({ lat: preferred.lat, lng: preferred.lng })); }
        catch { /* Saved address can still be selected for this visit. */ }
      }
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not load saved addresses."); }
    finally { setLoading(false); }
  }

  useEffect(() => { void load(); }, []);

  function locate() {
    setError("");
    setMessage("");
    if (!navigator.geolocation) {
      setError("Location is not available in this browser.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => setPoint({ lat: coords.latitude, lng: coords.longitude }),
      () => setError("Could not read your location. Allow location access and try again."),
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!point) {
      setError("Set the address location before saving.");
      return;
    }
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/account/addresses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label, landmark, note, lat: point.lat, lng: point.lng, isDefault: addresses.length === 0 }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not save this address.");
      setLabel("");
      setLandmark("");
      setNote("");
      setPoint(null);
      setMessage("Address saved.");
      await load();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not save this address."); }
    finally { setBusy(false); }
  }

  async function remove(id: string) {
    if (!window.confirm("Remove this saved address?")) return;
    setError("");
    try {
      const response = await fetch(`/api/account/addresses/${id}`, { method: "DELETE" });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not remove this address.");
      await load();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not remove this address."); }
  }

  function selectAddress(address: Address) {
    try {
      localStorage.setItem("freshamade-location", JSON.stringify({ lat: address.lat, lng: address.lng }));
      window.location.assign("/cart");
    } catch {
      setError("Could not select this address in browser storage.");
    }
  }

  return <main className="mx-auto min-h-screen max-w-xl px-4 py-8 pb-40">
    <Link className="font-bold text-[var(--primary-700)]" href="/account">← Account</Link>
    <h1 className="my-7 text-3xl font-black">Saved addresses</h1>
    <form className="card space-y-4 p-5" onSubmit={(event) => void save(event)}>
      <h2 className="font-bold">Add an address</h2>
      <label className="block text-sm font-semibold">Label<input className="field mt-1" required maxLength={40} value={label} onChange={(event) => setLabel(event.target.value)} placeholder="Home, work..." /></label>
      <label className="block text-sm font-semibold">Landmark<input className="field mt-1" maxLength={200} value={landmark} onChange={(event) => setLandmark(event.target.value)} placeholder="Nearby landmark" /></label>
      <label className="block text-sm font-semibold">Delivery note<textarea className="field mt-1" maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Gate, directions, or other delivery details" /></label>
      <button className="btn btn-secondary w-full" type="button" onClick={locate}>{point ? "Location captured" : "Use my current location"}</button>
      {point && <p className="text-xs text-[var(--muted)]">Coordinates captured: {point.lat.toFixed(5)}, {point.lng.toFixed(5)}</p>}
      <button className="btn btn-primary w-full" disabled={busy || !point}>{busy ? "Saving..." : "Save address"}</button>
    </form>
    {message && <p className="mt-4 text-sm text-[var(--primary-700)]" role="status">{message}</p>}
    {error && <p className="mt-4 text-sm text-[var(--danger)]" role="alert">{error}</p>}
    <section className="mt-7 space-y-3">
      <h2 className="text-lg font-bold">Your addresses</h2>
      {loading ? <p className="text-sm text-[var(--muted)]">Loading addresses...</p> : addresses.length === 0
        ? <p className="text-sm text-[var(--muted)]">No saved addresses yet.</p>
        : addresses.map((address) => <article className="card p-4" key={address.id}>
          <div className="flex items-start justify-between gap-3">
            <div><h3 className="font-bold">{address.label}{address.is_default ? " · Default" : ""}</h3>
              {address.landmark && <p className="mt-1 text-sm text-[var(--text-2)]">{address.landmark}</p>}
              {address.note && <p className="mt-1 text-sm text-[var(--muted)]">{address.note}</p>}
            </div>
            <button className="text-sm font-bold text-[var(--danger)] underline" type="button" onClick={() => void remove(address.id)}>Remove</button>
          </div>
          <button className="btn btn-secondary mt-4 w-full" type="button" onClick={() => selectAddress(address)}>Use for my next order</button>
        </article>)}
    </section>
  </main>;
}
