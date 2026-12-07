"use client";

import { useEffect, useState } from "react";
import { ensureCustomerSession } from "@/lib/customer-session";
import { CustomerHeader } from "./customer-header";

type Address = {
  id: string;
  label: string;
  lat: number;
  lng: number;
  landmark: string | null;
  note: string | null;
  is_default: boolean;
};
type AddressSuggestion = { label: string; lat: number; lng: number };

export function CustomerAddresses() {
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [editingAddress, setEditingAddress] = useState<Address | null>(null);
  const [label, setLabel] = useState("");
  const [landmark, setLandmark] = useState("");
  const [note, setNote] = useState("");
  const [point, setPoint] = useState<{ lat: number; lng: number } | null>(null);
  const [suggestions, setSuggestions] = useState<AddressSuggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function load() {
    setLoading(true);
    setError("");
    try {
      await ensureCustomerSession();
      const response = await fetch("/api/account/addresses", { cache: "no-store" });
      const result = await response.json() as { addresses?: Address[]; error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not load saved addresses.");
      const saved = result.addresses ?? [];
      setAddresses(saved);
      const preferred = saved.find((address) => address.is_default);
      if (preferred) {
        try {
          const current = JSON.parse(localStorage.getItem("freshamade-location") ?? "null") as { lat?: number; lng?: number } | null;
          if (!current || !Number.isFinite(current.lat) || !Number.isFinite(current.lng)) {
            localStorage.setItem("freshamade-location", JSON.stringify({
              lat: preferred.lat,
              lng: preferred.lng,
              label: preferred.landmark || preferred.label,
            }));
          }
        } catch { /* Saved address can still be selected for this visit. */ }
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load saved addresses.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, []);

  function resetForm() {
    setEditingAddress(null);
    setLabel("");
    setLandmark("");
    setNote("");
    setPoint(null);
    setSuggestions([]);
  }

  function startEditing(address: Address) {
    setEditingAddress(address);
    setLabel(address.label);
    setLandmark(address.landmark ?? "");
    setNote(address.note ?? "");
    setPoint({ lat: address.lat, lng: address.lng });
    setError("");
    setMessage("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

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

  async function searchAddress() {
    const query = landmark.trim();
    if (query.length < 4) {
      setError("Enter at least four characters to search for an address.");
      return;
    }
    setSearching(true);
    setError("");
    try {
      const params = new URLSearchParams({
        format: "jsonv2",
        limit: "5",
        countrycodes: "za",
        "accept-language": "en",
        q: query,
      });
      const response = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`);
      if (!response.ok) throw new Error("Address search is temporarily unavailable.");
      const results = await response.json() as Array<{ display_name?: string; lat?: string; lon?: string }>;
      const matches = results.flatMap((result) => {
        const lat = Number(result.lat);
        const lng = Number(result.lon);
        if (!result.display_name || !Number.isFinite(lat) || !Number.isFinite(lng)) return [];
        return [{
          label: result.display_name.split(",").map((part) => part.trim()).filter((part) => part !== "South Africa").slice(0, 4).join(", "),
          lat,
          lng,
        }];
      });
      setSuggestions(matches);
      if (!matches.length) setError("No matching address found. Try a street, area, or nearby landmark.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not search for that address.");
    } finally {
      setSearching(false);
    }
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!point) {
      setError("Set the map location before saving.");
      return;
    }
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await ensureCustomerSession();
      const response = await fetch("/api/account/addresses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(editingAddress ? { id: editingAddress.id } : {}),
          label,
          landmark,
          note,
          lat: point.lat,
          lng: point.lng,
          isDefault: editingAddress?.is_default ?? addresses.length === 0,
        }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not save this address.");
      setMessage(editingAddress ? "Address updated." : "Address saved.");
      resetForm();
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save this address.");
    } finally {
      setBusy(false);
    }
  }

  async function setDefault(address: Address) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await ensureCustomerSession();
      const response = await fetch("/api/account/addresses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: address.id,
          label: address.label,
          landmark: address.landmark ?? "",
          note: address.note ?? "",
          lat: address.lat,
          lng: address.lng,
          isDefault: true,
        }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not update your default address.");
      const detail = { lat: address.lat, lng: address.lng, label: address.landmark || address.label };
      try { localStorage.setItem("freshamade-location", JSON.stringify(detail)); } catch { /* The default remains saved on the account. */ }
      window.dispatchEvent(new CustomEvent("freshmade:location-updated", { detail }));
      setMessage(`${address.label} is now your default address.`);
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update your default address.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (!window.confirm("Remove this saved address?")) return;
    setBusy(true);
    setError("");
    try {
      await ensureCustomerSession();
      const response = await fetch(`/api/account/addresses/${id}`, { method: "DELETE" });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not remove this address.");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not remove this address.");
    } finally {
      setBusy(false);
    }
  }

  function selectAddress(address: Address) {
    const label = address.landmark || address.label;
    try {
      localStorage.setItem("freshamade-location", JSON.stringify({ lat: address.lat, lng: address.lng, label }));
    } catch {
      setError("Could not select this address in browser storage.");
      return;
    }
    window.dispatchEvent(new CustomEvent("freshmade:location-updated", {
      detail: { lat: address.lat, lng: address.lng, label },
    }));
    window.location.assign("/cart");
  }

  return <div className="customer-app cm-account-page">
    <CustomerHeader backHref="/account" backLabel="Account" />
    <main className="cm-page">
      <div className="cm-page-heading">
        <p className="cm-eyebrow">DELIVERY DETAILS</p>
        <h1>Saved addresses</h1>
        <p>Save a delivery point and the directions your driver will need.</p>
      </div>
      <form className="cm-settings-card cm-address-form" onSubmit={(event) => void save(event)}>
        <h2>{editingAddress ? "Edit address" : "Add an address"}</h2>
        <label className="cm-form-field">Address label<input className="cm-input" required maxLength={40} value={label} onChange={(event) => setLabel(event.target.value)} placeholder="Home, work..." /></label>
        <label className="cm-form-field">Street / area or landmark<input className="cm-input" required minLength={2} maxLength={200} value={landmark} onChange={(event) => { setLandmark(event.target.value); setPoint(null); setSuggestions([]); }} placeholder="Street, township, nearby landmark" autoComplete="street-address" /></label>
        <p className="cm-address-search-consent">Searching shares this address text with OpenStreetMap.</p>
        <button className="cm-button cm-button--secondary cm-button--small cm-address-search" type="button" disabled={searching} onClick={() => void searchAddress()}>{searching ? "Searching..." : "Search address"}</button>
        {suggestions.length > 0 && <div className="cm-address-suggestions" aria-label="Address search results">
          {suggestions.map((suggestion, index) => <button key={`${suggestion.lat}-${suggestion.lng}-${index}`} type="button" onClick={() => {
            setLandmark(suggestion.label);
            setPoint({ lat: suggestion.lat, lng: suggestion.lng });
            setSuggestions([]);
            setError("");
          }}><AddressLocationIcon /><span>{suggestion.label}</span></button>)}
        </div>}
        <label className="cm-form-field">Delivery note <span>Optional</span><textarea className="cm-input" maxLength={500} rows={3} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Gate, directions, or other delivery details" /></label>
        <div className="cm-address-location">
          <div><strong>Map location</strong><p>{point ? "Coordinates saved for delivery distance." : "Required to calculate delivery distance."}</p></div>
          <button className="cm-button cm-button--secondary cm-button--small" type="button" onClick={locate}>Use my location</button>
        </div>
        {point && <p className="cm-address-coordinates">Location captured: {point.lat.toFixed(5)}, {point.lng.toFixed(5)}</p>}
        {error && <p className="cm-form-error" role="alert">{error}</p>}
        {message && <p className="cm-form-success" role="status">{message}</p>}
        <div className="cm-address-actions">
          <button className="cm-button" type="submit" disabled={busy || !point}>{busy ? "Saving..." : editingAddress ? "Save changes" : "Save address"}</button>
          {editingAddress && <button className="cm-button cm-button--secondary" type="button" onClick={resetForm}>Cancel</button>}
        </div>
      </form>

      <section className="cm-address-list">
        <h2>Your addresses</h2>
        {loading ? <p className="cm-settings-note">Loading saved addresses...</p> : addresses.length === 0
          ? <div className="cm-empty-state"><span className="cm-empty-icon" aria-hidden>⌖</span><h2>No saved addresses yet</h2><p>Add your home or work delivery point above.</p></div>
          : addresses.map((address) => <article className="cm-settings-card cm-address-card" key={address.id}>
            <div className="cm-address-card-heading">
              <div><h3>{address.label}</h3>{address.is_default && <span className="cm-status-tag">Default address</span>}</div>
              <button className="cm-link-button" type="button" disabled={busy} onClick={() => startEditing(address)}>Edit</button>
            </div>
            {address.landmark && <p className="cm-address-text">{address.landmark}</p>}
            {address.note && <p className="cm-address-note">{address.note}</p>}
            <div className="cm-address-card-actions">
              <button className="cm-button" type="button" disabled={busy} onClick={() => selectAddress(address)}>Use for my next order</button>
              {!address.is_default && <button className="cm-button cm-button--secondary" type="button" disabled={busy} onClick={() => void setDefault(address)}>Set as default</button>}
              <button className="cm-link-button cm-link-button--danger" type="button" disabled={busy} onClick={() => void remove(address.id)}>Remove</button>
            </div>
          </article>)}
      </section>
    </main>
  </div>;
}

function AddressLocationIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></svg>;
}
