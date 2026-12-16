

"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { ensureCustomerSession } from "@/lib/customer-session";
import { readCachedDeliveryLocation, saveCachedDeliveryLocation, type CachedDeliveryLocation } from "@/lib/customer-address-cache";
import { useAccurateLocation } from "@/hooks/useAccurateLocation";
import { useGooglePlacesAutocomplete, type GooglePlaceSuggestion } from "@/hooks/useGooglePlacesAutocomplete";
import { GooglePlacesAttribution } from "@/components/maps/google-places-attribution";
import { reverseGeocode } from "@/lib/geocoding";
import { CustomerHeader, CustomerPageBack } from "./customer-header";
import { Loader } from "@/components/ui/loader";

const DeliveryLocationPicker = dynamic(() => import("../DeliveryLocationPicker"), { ssr: false });

type Address = {
  id: string;
  label: string;
  lat: number;
  lng: number;
  landmark: string | null;
  typed_address_line: string | null;
  formatted_address: string | null;
  google_place_id: string | null;
  location_accuracy_m: number | null;
  location_source: "search" | "gps" | "map_pin" | null;
  note: string | null;
  is_default: boolean;
};
export function CustomerAddresses() {
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [recoverableLocation, setRecoverableLocation] = useState<CachedDeliveryLocation | null>(null);
  const [editingAddress, setEditingAddress] = useState<Address | null>(null);
  const [menuAddress, setMenuAddress] = useState<Address | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [landmark, setLandmark] = useState("");
  const [formattedAddress, setFormattedAddress] = useState("");
  const [googlePlaceId, setGooglePlaceId] = useState<string | null>(null);
  const [locationSource, setLocationSource] = useState<"search" | "gps" | "map_pin">("map_pin");
  const [note, setNote] = useState("");
  const [point, setPoint] = useState<{ lat: number; lng: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [locationBusy, setLocationBusy] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [locationAccuracy, setLocationAccuracy] = useState<number | null>(null);
  const [locationLookupMessage, setLocationLookupMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const { locate: getAccurateLocation } = useAccurateLocation();
  const locationLookupId = useRef(0);
  const placesSearch = useGooglePlacesAutocomplete(formOpen ? landmark : "", point);

  async function load() {
    setLoading(true);
    setError("");
    setRecoverableLocation(null);
    try {
      await ensureCustomerSession();
      const response = await fetch("/api/account/addresses", { cache: "no-store" });
      const result = await response.json() as { addresses?: Address[]; error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not load saved addresses.");
      const saved = result.addresses ?? [];
      setAddresses(saved);
      setRecoverableLocation(saved.length === 0 ? readCachedDeliveryLocation() : null);
      const preferred = saved.find((address) => address.is_default);
      if (preferred) {
        try {
          const current = JSON.parse(localStorage.getItem("freshamade-location") ?? "null") as { lat?: number; lng?: number } | null;
          if (!current || !Number.isFinite(current.lat) || !Number.isFinite(current.lng)) {
            localStorage.setItem("freshamade-location", JSON.stringify({
              lat: preferred.lat,
              lng: preferred.lng,
              accuracy: preferred.location_accuracy_m ?? undefined,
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
    locationLookupId.current += 1;
    setMenuAddress(null);
    setEditingAddress(null);
    setLabel("");
    setLandmark("");
    setFormattedAddress("");
    setGooglePlaceId(null);
    setLocationSource("map_pin");
    setNote("");
    setPoint(null);
    setLocationAccuracy(null);
    setLocationLookupMessage("");
    setMapOpen(false);
    setFormOpen(false);
  }

  async function recoverCachedAddress() {
    if (!recoverableLocation) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await saveCachedDeliveryLocation(recoverableLocation);
      setMessage("Your browser's delivery location is now saved to this account.");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save this address to your account.");
    } finally {
      setBusy(false);
    }
  }

  function startEditing(address: Address) {
    locationLookupId.current += 1;
    setMenuAddress(null);
    setEditingAddress(address);
    setLabel(address.label);
    setLandmark(address.landmark ?? "");
    setFormattedAddress(address.formatted_address ?? "");
    setGooglePlaceId(address.google_place_id);
    setLocationSource(address.location_source ?? "map_pin");
    setNote(address.note ?? "");
    setPoint({ lat: address.lat, lng: address.lng });
    setLocationAccuracy(address.location_accuracy_m);
    setLocationLookupMessage("");
    setError("");
    setMessage("");
    setFormOpen(true);
  }

  async function locate() {
    setError("");
    setMessage("");
    setLocationBusy(true);
    try {
      const fix = await getAccurateLocation();
      const lookupId = ++locationLookupId.current;
      setPoint({ lat: fix.lat, lng: fix.lng });
      setLocationAccuracy(fix.accuracy);
      setLocationSource("gps");
      setGooglePlaceId(null);
      setFormattedAddress("");
      setLocationLookupMessage(fix.accuracy <= 30 ? "Looking up the nearby area…" : "");
      if (fix.accuracy > 30) {
        setMapOpen(true);
        setError("GPS accuracy is over 30 m. Confirm your exact pin in satellite view before saving.");
      } else {
        void reverseGeocode(fix.lat, fix.lng, undefined, fix.accuracy).then((address) => {
          if (locationLookupId.current !== lookupId) return;
          setFormattedAddress(address?.formattedAddress ?? "");
          setGooglePlaceId(address?.placeId ?? null);
          setLocationLookupMessage(address
            ? ""
            : "No nearby street address was found. Your GPS pin is still set; enter the street yourself.");
        }).catch(() => {
          if (locationLookupId.current === lookupId) {
            setLocationLookupMessage("Address lookup failed. Your GPS pin is still set; enter the street yourself.");
          }
        });
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not read your location.");
    } finally {
      setLocationBusy(false);
    }
  }

  function chooseMapLocation(selection: { formattedAddress: string; landmarkNote: string; lat: number; lng: number; accuracy: number | null }) {
    locationLookupId.current += 1;
    setFormattedAddress(selection.formattedAddress);
    setLocationLookupMessage("");
    setNote(selection.landmarkNote);
    setPoint({ lat: selection.lat, lng: selection.lng });
    setLocationAccuracy(selection.accuracy);
    setGooglePlaceId(null);
    setLocationSource("map_pin");
    setMapOpen(false);
    setError("");
  }

  async function chooseSuggestion(suggestion: GooglePlaceSuggestion) {
    locationLookupId.current += 1;
    setBusy(true);
    setError("");
    try {
      const place = await placesSearch.fetchPlaceDetails(suggestion);
      setPoint({ lat: place.lat, lng: place.lng });
      setLandmark(place.street || suggestion.label);
      setFormattedAddress(place.formattedAddress);
      setLocationLookupMessage("");
      setGooglePlaceId(place.placeId);
      setLocationAccuracy(null);
      setLocationSource("search");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load that Google Maps place.");
    } finally {
      setBusy(false);
    }
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!point) {
      setError("Set the map location before saving.");
      return;
    }
    if (locationSource === "gps" && locationAccuracy !== null && locationAccuracy > 30) {
      setError("GPS accuracy is over 30 m. Confirm your exact pin in satellite view before saving.");
      setMapOpen(true);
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
          typedAddressLine: landmark.trim(),
          formattedAddress: formattedAddress.trim(),
          googlePlaceId,
          locationAccuracyM: locationAccuracy === null ? null : Math.ceil(locationAccuracy),
          locationSource,
          pinConfirmed: locationSource === "map_pin",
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
          typedAddressLine: address.typed_address_line ?? address.landmark ?? "",
          formattedAddress: address.formatted_address ?? "",
          googlePlaceId: address.google_place_id,
          locationAccuracyM: address.location_accuracy_m,
          locationSource: address.location_source ?? "map_pin",
          pinConfirmed: true,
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

  return <><div className="customer-app cm-account-page cm-saved-addresses">
    <CustomerHeader />
    <main className="cm-page cm-addresses-page">
      <CustomerPageBack />
      <div className="cm-page-heading">
        <p className="cm-eyebrow">DELIVERY DETAILS</p>
        <h1>Saved addresses</h1>
        <p>Choose where your orders go. Your default is used first at checkout.</p>
      </div>
      <div className="cm-address-toolbar">
        <h2>{!loading ? `${addresses.length} saved` : "Saved addresses"}</h2>
        <button className="cm-address-add" type="button" onClick={() => { resetForm(); setFormOpen(true); }}>+ Add a new address</button>
      </div>
      {loading ? <Loader size={48} label="Loading saved addresses…" className="fm-loader--block" /> : addresses.length === 0
        ? recoverableLocation
          ? <div className="cm-settings-card cm-address-recovery">
            <p><strong>Last delivery location</strong><small>{recoverableLocation.label} is saved on this browser, not to this account.</small></p>
            <button className="cm-button cm-button--secondary" type="button" aria-busy={busy} disabled={busy} onClick={() => void recoverCachedAddress()}>{busy ? "Saving..." : "Save to account"}</button>
            <button className="cm-link-button" type="button" onClick={() => { resetForm(); setFormOpen(true); }}>Add a different address</button>
          </div>
          : <div className="cm-empty-state"><span className="cm-empty-icon" aria-hidden>⌖</span><h2>No saved addresses yet</h2><p>Add your home or work delivery point to make checkout quicker.</p><button className="cm-button" type="button" onClick={() => { resetForm(); setFormOpen(true); }}>Add your first address</button></div>
        : <div className="cm-address-list">{addresses.map((address) => <article className="cm-settings-card cm-address-card" key={address.id}>
          <div className="cm-address-card-heading">
            <span className="cm-address-row-icon">{address.label.toLowerCase() === "home" ? <AddressHomeIcon /> : <AddressLocationIcon />}</span>
            <div className="cm-address-card-title"><h3>{address.label}</h3>{address.is_default && <span className="cm-status-tag">Default</span>}</div>
            <button className="cm-address-options" type="button" aria-label={`Options for ${address.label}`} disabled={busy} onClick={() => setMenuAddress(address)}><AddressMoreIcon /></button>
          </div>
          {(address.typed_address_line || address.landmark || address.formatted_address) && <p className="cm-address-text">
            {[address.typed_address_line || address.landmark, address.formatted_address]
              .filter((value): value is string => Boolean(value?.trim()))
              .filter((value, index, values) => values.indexOf(value) === index)
              .join(", ")}
          </p>}
          {address.note && <p className="cm-address-note">Driver note: {address.note}</p>}
        </article>)}</div>}
      {error && !formOpen && <p className="cm-form-error" role="alert">{error}</p>}
      {message && !formOpen && <p className="cm-form-success" role="status">{message}</p>}
    </main>
    {formOpen && <div className="cm-address-modal" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) resetForm(); }}>
      <section className="cm-address-modal-panel" role="dialog" aria-modal="true" aria-labelledby="cm-address-modal-title">
        <div className="cm-modal-grab" />
        <div className="cm-modal-heading"><h2 id="cm-address-modal-title">{editingAddress ? "Edit address" : "Add an address"}</h2><button className="cm-modal-close" type="button" aria-label="Close" onClick={resetForm}>×</button></div>
        <form className="cm-settings-card cm-address-form" onSubmit={(event) => void save(event)}>
          <label className="cm-form-field">Address label<input className="cm-input" required maxLength={40} value={label} onChange={(event) => setLabel(event.target.value)} placeholder="Home, work..." /></label>
          <label className="cm-form-field">House number and street<input className="cm-input" required minLength={2} maxLength={200} value={landmark} onChange={(event) => {
            locationLookupId.current += 1;
            setLocationLookupMessage("");
            setLandmark(event.target.value);
            setPoint(null);
            setFormattedAddress("");
            setGooglePlaceId(null);
            setLocationAccuracy(null);
            setLocationSource("search");
            setError("");
          }} placeholder="e.g. 761 Sebata Street" autoComplete="off" /></label>
          {placesSearch.searching && <p className="cm-address-search-consent" role="status">Searching Google Maps...</p>}
          {placesSearch.suggestions.length > 0 && <div className="cm-address-suggestions" aria-label="Google Maps address suggestions">
            {placesSearch.suggestions.map((suggestion) => <button key={suggestion.placeId} type="button" disabled={busy} onClick={() => void chooseSuggestion(suggestion)}><AddressLocationIcon /><span>{suggestion.label}</span></button>)}
            <GooglePlacesAttribution />
          </div>}
          {placesSearch.error && <p className="cm-address-search-consent" role="status">{placesSearch.error}</p>}
          {placesSearch.hasSearched && !placesSearch.searching && !placesSearch.suggestions.length && !placesSearch.error
            && <p className="cm-form-error" role="status">We couldn&apos;t find that address. Tap &apos;Choose on map&apos;, drop the pin on your spot, and type your street yourself.</p>}
          {formattedAddress && <p className="cm-address-search-consent" aria-live="polite">Area: {formattedAddress}</p>}
          <label className="cm-form-field">Delivery note <span>Optional</span><textarea className="cm-input" maxLength={500} rows={3} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Gate, directions, or other delivery details" /></label>
          <div className="cm-address-location">
            <div><strong>Map location</strong><p>{point ? "Coordinates saved for delivery distance." : "Required to calculate delivery distance."}</p></div>
            <div className="cm-address-card-actions">
              <button className="cm-button cm-button--secondary cm-button--small" type="button" onClick={() => setMapOpen(true)}>{point ? "Adjust on map" : "Choose on map"}</button>
              <button className="cm-button cm-button--secondary cm-button--small" type="button" aria-busy={locationBusy} disabled={locationBusy} onClick={() => void locate()}>{locationBusy ? "Getting location..." : "Use my location"}</button>
            </div>
          </div>
          {point && <p className="cm-address-coordinates">Location captured: {point.lat.toFixed(5)}, {point.lng.toFixed(5)}{locationAccuracy !== null ? ` · GPS accuracy ±${Math.round(locationAccuracy)} m` : ""}</p>}
          {locationLookupMessage && <p className="cm-address-search-consent" role="status">{locationLookupMessage}</p>}
          {error && <p className="cm-form-error" role="alert">{error}</p>}
          {message && <p className="cm-form-success" role="status">{message}</p>}
          <div className="cm-address-actions">
            <button className="cm-button" type="submit" aria-busy={busy} disabled={busy || !point}>{busy ? "Saving..." : editingAddress ? "Save changes" : "Save address"}</button>
            {editingAddress && <button className="cm-button cm-button--secondary" type="button" onClick={resetForm}>Cancel</button>}
          </div>
        </form>
      </section>
    </div>}
    {menuAddress && <div className="cm-address-modal cm-address-options-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setMenuAddress(null); }}>
      <section className="cm-address-options-sheet" role="dialog" aria-modal="true" aria-labelledby="cm-address-options-title">
        <div className="cm-modal-grab" />
        <div className="cm-modal-heading"><h2 id="cm-address-options-title">{menuAddress.label}</h2><button className="cm-modal-close" type="button" aria-label="Close address options" onClick={() => setMenuAddress(null)}>×</button></div>
        <p className="cm-address-text">{[menuAddress.typed_address_line || menuAddress.landmark, menuAddress.formatted_address].filter(Boolean).join(", ")}</p>
        <div className="cm-address-option-list">
          {!menuAddress.is_default && <button type="button" onClick={() => { const selected = menuAddress; setMenuAddress(null); void setDefault(selected); }}><AddressCheckIcon />Set as default</button>}
          <button type="button" onClick={() => startEditing(menuAddress)}><AddressEditIcon />Edit address</button>
          <button className="is-danger" type="button" disabled={busy} onClick={() => { const selected = menuAddress; setMenuAddress(null); void remove(selected.id); }}><AddressTrashIcon />Remove address</button>
        </div>
      </section>
    </div>}
  </div>{mapOpen && <DeliveryLocationPicker
    initialPoint={point}
    initialLabel={landmark}
    initialLandmarkNote={note}
    initialAccuracy={locationAccuracy}
    onClose={() => setMapOpen(false)}
    onConfirm={chooseMapLocation}
  />}</>;
}

function AddressLocationIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></svg>;
}

function AddressHomeIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 11 9-7 9 7v9H3z" /><path d="M9 20v-6h6v6" /></svg>;
}

function AddressMoreIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.5" /><circle cx="12" cy="12" r="1.5" /><circle cx="19" cy="12" r="1.5" /></svg>;
}

function AddressCheckIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 6" /></svg>;
}

function AddressEditIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="m13.5 6.5 4 4" /></svg>;
}

function AddressTrashIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" /></svg>;
}
