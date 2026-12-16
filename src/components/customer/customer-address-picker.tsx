"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { Loader } from "@/components/ui/loader";
import { ensureCustomerSession } from "@/lib/customer-session";
import { readCachedDeliveryLocation, saveCachedDeliveryLocation, type CachedDeliveryLocation } from "@/lib/customer-address-cache";
import { useAccurateLocation } from "@/hooks/useAccurateLocation";
import { useGooglePlacesAutocomplete, type GooglePlaceSuggestion } from "@/hooks/useGooglePlacesAutocomplete";
import { GooglePlacesAttribution } from "@/components/maps/google-places-attribution";

const DeliveryLocationPicker = dynamic(() => import("../DeliveryLocationPicker"), { ssr: false });

type Address = {
  id: string;
  label: string;
  lat: number;
  lng: number;
  location_accuracy_m?: number | null;
  landmark: string | null;
  note: string | null;
  is_default: boolean;
};

type SavedPoint = { lat: number; lng: number; accuracy?: number; label?: string; isCurrentLocation?: boolean };
type AddressKind = "Home" | "Work" | "School" | "Other";

const kinds: AddressKind[] = ["Home", "Work", "School", "Other"];

function readSavedPoint(): SavedPoint | null {
  try {
    const value = JSON.parse(localStorage.getItem("freshamade-location") ?? "null") as Partial<SavedPoint> | null;
    if (value && Number.isFinite(value.lat) && Number.isFinite(value.lng)) {
      return { lat: value.lat as number, lng: value.lng as number, accuracy: value.accuracy, label: value.label, isCurrentLocation: value.isCurrentLocation };
    }
  } catch { /* No selected address has been saved yet. */ }
  return null;
}

export function CustomerAddressPicker() {
  const [open, setOpen] = useState(false);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [selected, setSelected] = useState<SavedPoint | null>(null);
  const [recoverableLocation, setRecoverableLocation] = useState<CachedDeliveryLocation | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [kind, setKind] = useState<AddressKind>("Home");
  const [customLabel, setCustomLabel] = useState("");
  const [addressText, setAddressText] = useState("");
  const [areaAddress, setAreaAddress] = useState("");
  const [googlePlaceId, setGooglePlaceId] = useState<string | null>(null);
  const [locationSource, setLocationSource] = useState<"search" | "gps" | "map_pin">("map_pin");
  const [note, setNote] = useState("");
  const [point, setPoint] = useState<{ lat: number; lng: number } | null>(null);
  const [saving, setSaving] = useState(false);
  const [locationBusy, setLocationBusy] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [locationAccuracy, setLocationAccuracy] = useState<number | null>(null);
  const { locate } = useAccurateLocation();
  const placesSearch = useGooglePlacesAutocomplete(
    formOpen && !point ? addressText : "",
    point ?? (selected ? { lat: selected.lat, lng: selected.lng } : null),
  );

  async function loadAddresses() {
    setLoading(true);
    setError("");
    setRecoverableLocation(null);
    try {
      await ensureCustomerSession();
      const response = await fetch("/api/account/addresses", { cache: "no-store" });
      const body = await response.json() as { addresses?: Address[]; error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not load your saved addresses.");
      const saved = body.addresses ?? [];
      setAddresses(saved);
      setRecoverableLocation(saved.length === 0 ? readCachedDeliveryLocation() : null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load your saved addresses.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const onOpen = () => {
      setSelected(readSavedPoint());
      setFormOpen(false);
      setError("");
      setOpen(true);
      void loadAddresses();
    };
    window.addEventListener("freshmade:open-addresses", onOpen);
    return () => window.removeEventListener("freshmade:open-addresses", onOpen);
  }, []);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  function chooseAddress(address: Address) {
    const detail = {
      lat: address.lat,
      lng: address.lng,
      accuracy: address.location_accuracy_m ?? undefined,
      label: address.landmark || address.label,
    };
    try {
      localStorage.setItem("freshamade-location", JSON.stringify(detail));
    } catch {
      setError("Could not save your selected delivery address in this browser.");
      return;
    }
    window.dispatchEvent(new CustomEvent("freshmade:location-updated", { detail }));
    setSelected(detail);
    setOpen(false);
  }

  async function recoverCachedAddress() {
    if (!recoverableLocation) return;
    setSaving(true);
    setError("");
    try {
      await saveCachedDeliveryLocation(recoverableLocation);
      await loadAddresses();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save this address to your account.");
    } finally {
      setSaving(false);
    }
  }

  async function useCurrentLocation() {
    setError("");
    setLocationBusy(true);
    try {
      const fix = await locate();
      if (fix.accuracy > 30) {
        setAddressText("");
        setAreaAddress("");
        setGooglePlaceId(null);
        setNote("");
        setKind("Home");
        setPoint({ lat: fix.lat, lng: fix.lng });
        setLocationAccuracy(fix.accuracy);
        setLocationSource("gps");
        setFormOpen(true);
        setMapOpen(true);
        setError("GPS accuracy is over 30 m. Confirm your exact pin in satellite view before saving.");
        return;
      }
      const detail = { lat: fix.lat, lng: fix.lng, accuracy: fix.accuracy, label: "Current location", isCurrentLocation: true };
      try {
        localStorage.setItem("freshamade-location", JSON.stringify(detail));
      } catch {
        throw new Error("Could not save this location in your browser.");
      }
      window.dispatchEvent(new CustomEvent("freshmade:location-updated", { detail }));
      setSelected(detail);
      setLocationAccuracy(fix.accuracy);
      setOpen(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not read your location.");
    } finally {
      setLocationBusy(false);
    }
  }

  function openForm() {
    setFormOpen(true);
    setError("");
    setAddressText("");
    setNote("");
    setCustomLabel("");
    setKind("Home");
    setPoint(null);
    setAreaAddress("");
    setGooglePlaceId(null);
    setLocationSource("map_pin");
    setLocationAccuracy(null);
  }

  function chooseMapLocation(selection: { formattedAddress: string; landmarkNote: string; lat: number; lng: number; accuracy: number | null }) {
    setAreaAddress(selection.formattedAddress);
    setNote(selection.landmarkNote);
    setPoint({ lat: selection.lat, lng: selection.lng });
    setLocationAccuracy(selection.accuracy);
    setGooglePlaceId(null);
    setLocationSource("map_pin");
    setError("");
    setMapOpen(false);
  }

  async function chooseSuggestion(suggestion: GooglePlaceSuggestion) {
    setSaving(true);
    setError("");
    try {
      const place = await placesSearch.fetchPlaceDetails(suggestion);
      setPoint({ lat: place.lat, lng: place.lng });
      setAddressText(place.street || suggestion.label);
      setAreaAddress(place.formattedAddress);
      setGooglePlaceId(place.placeId);
      setLocationAccuracy(null);
      setLocationSource("search");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load that Google Maps place.");
    } finally {
      setSaving(false);
    }
  }

  async function saveAddress(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!point) {
      setError("Choose a Google result or pin your delivery point on the map.");
      return;
    }
    if (locationSource === "gps" && locationAccuracy !== null && locationAccuracy > 30) {
      setError("GPS accuracy is over 30 m. Confirm your exact pin in satellite view before saving.");
      setMapOpen(true);
      return;
    }
    const label = kind === "Other" ? customLabel.trim() : kind;
    if (!label) {
      setError("Enter a name for this address.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await ensureCustomerSession();
      const response = await fetch("/api/account/addresses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label,
          landmark: addressText.trim(),
          typedAddressLine: addressText.trim(),
          formattedAddress: areaAddress.trim(),
          googlePlaceId,
          locationAccuracyM: locationAccuracy === null ? null : Math.ceil(locationAccuracy),
          locationSource,
          pinConfirmed: locationSource === "map_pin",
          note: note.trim(),
          lat: point.lat,
          lng: point.lng,
          isDefault: addresses.length === 0,
        }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not save this address.");
      const detail = { ...point, label: [addressText.trim(), areaAddress.trim()].filter(Boolean).join(", ") || label };
      try {
        localStorage.setItem("freshamade-location", JSON.stringify(detail));
      } catch {
        throw new Error("Address was saved, but this browser could not remember the selected location.");
      }
      window.dispatchEvent(new CustomEvent("freshmade:location-updated", { detail }));
      setSelected(detail);
      setOpen(false);
      void loadAddresses();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save this address.");
    } finally {
      setSaving(false);
    }
  }

  const currentLocationSelected = selected?.isCurrentLocation === true || selected?.label === "Current location" || selected?.label === "Near you";
  if (!open) return null;
  return <><div className="cm-address-overlay" onMouseDown={(event) => {
    if (event.target === event.currentTarget) setOpen(false);
  }}>
    <section className="cm-address-sheet" role="dialog" aria-modal="true" aria-labelledby="cm-address-title">
      <header className="cm-address-sheet-heading">
        {formOpen && <button className="cm-address-close" type="button" aria-label="Back to saved addresses" onClick={() => { setFormOpen(false); setError(""); }}><BackIcon /></button>}
        <h2 id="cm-address-title">{formOpen ? "Add address" : "Delivery address"}</h2>
        {formOpen
          ? <span className="cm-address-heading-spacer" aria-hidden />
          : <button className="cm-address-close" type="button" aria-label="Close address picker" onClick={() => setOpen(false)}><CloseIcon /></button>}
      </header>

      <div className="cm-address-sheet-body">
        {formOpen ? <form className="cm-address-quick-form" onSubmit={(event) => void saveAddress(event)}>
          <label className="cm-form-field">Address
            <input
              className="cm-input"
              value={addressText}
              onChange={(event) => {
                setAddressText(event.target.value);
                setPoint(null);
                setAreaAddress("");
                setGooglePlaceId(null);
                setLocationAccuracy(null);
                setLocationSource("search");
                setError("");
              }}
              placeholder="House number and street"
              autoComplete="off"
              required
            />
          </label>
          {placesSearch.searching && <p className="cm-address-search-consent" role="status">Searching Google Maps…</p>}
          {placesSearch.suggestions.length > 0 && <div className="cm-address-suggestions" aria-label="Google Maps address suggestions">
            {placesSearch.suggestions.map((suggestion) => <button
              key={suggestion.placeId}
              type="button"
              disabled={saving}
              onClick={() => void chooseSuggestion(suggestion)}
            >
              <AddressPinIcon /><span>{suggestion.label}</span>
            </button>)}
            <GooglePlacesAttribution />
          </div>}
          {placesSearch.error && <p className="cm-address-search-consent" role="status">{placesSearch.error}</p>}
          {placesSearch.hasSearched && !placesSearch.searching && !placesSearch.suggestions.length && !placesSearch.error
            && <p className="cm-form-error" role="status">We couldn&apos;t find that address. Tap &apos;Choose on map&apos;, drop the pin on your spot, and type your street yourself.</p>}
          {areaAddress && <p className="cm-address-search-consent" aria-live="polite">Area: {areaAddress}</p>}
          <div className="cm-address-map-confirmation">
            {point
              ? <p role="status">✓ Map point selected for this address.</p>
              : <p className="cm-address-search-consent">Choose a search result or pin your delivery point on the map.</p>}
            <button type="button" className="cm-button cm-button--secondary cm-button--small" onClick={() => setMapOpen(true)}>
              {point ? "Adjust pin on map" : "Choose on map"}
            </button>
          </div>

          <fieldset className="cm-address-label-field">
            <legend>Save as</legend>
            <div>{kinds.map((value) => <button key={value} className={kind === value ? "is-selected" : ""} type="button" onClick={() => setKind(value)}>{value}</button>)}</div>
          </fieldset>
          {kind === "Other" && <label className="cm-form-field">Name this place
            <input className="cm-input" maxLength={24} value={customLabel} onChange={(event) => setCustomLabel(event.target.value)} placeholder="e.g. Gran's house" required />
          </label>}
          <label className="cm-form-field">Directions for the driver (optional)
            <input className="cm-input" maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Gate colour, landmark, flat number" />
          </label>
          {error && <p className="cm-form-error" role="alert">{error}</p>}
          <button className="cm-button cm-address-save" type="submit" aria-busy={saving} disabled={saving || !point}>{saving ? "Saving..." : "Save address"}</button>
        </form> : <>
          <button className={`cm-address-row ${currentLocationSelected ? "is-selected" : ""}`} type="button" aria-busy={locationBusy} disabled={locationBusy} onClick={useCurrentLocation}>
            <span className="cm-address-row-icon"><LocateIcon /></span>
            <span className="cm-address-row-copy">
              <strong>{currentLocationSelected ? selected?.label || "Current location" : "Use my current location"}</strong>
              <small>{locationBusy ? "Finding you…" : currentLocationSelected ? "Selected for delivery" : "Find me automatically"}</small>
            </span>
            {currentLocationSelected && <span className="cm-address-row-check" aria-label="Selected">✓</span>}
          </button>
          <p className="cm-address-search-consent">Your coordinates are used to find a nearby address.</p>
          {loading ? <Loader size={36} label="Loading saved addresses…" className="fm-loader--block" /> : addresses.map((address) => {
            const isSelected = selected !== null && Math.abs(selected.lat - address.lat) < 0.00001 && Math.abs(selected.lng - address.lng) < 0.00001;
            return <AddressRow key={address.id} label={address.label} detail={address.landmark ?? ""} selected={isSelected} onClick={() => chooseAddress(address)} />;
          })}
          {!loading && recoverableLocation && <div className="cm-address-recovery">
            <p><strong>Last delivery location</strong><small>{recoverableLocation.label} is saved on this browser, not to this account.</small></p>
            <button className="cm-button cm-button--secondary cm-button--small" type="button" aria-busy={saving} disabled={saving} onClick={() => void recoverCachedAddress()}>{saving ? "Saving..." : "Save to account"}</button>
          </div>}
          {error && <p className="cm-form-error" role="alert">{error}</p>}
          <button className="cm-address-row cm-address-add" type="button" onClick={openForm}>
            <span className="cm-address-row-icon"><PlusIcon /></span>
            <span className="cm-address-row-copy"><strong>Add new address</strong><small>Type it in and give it a name</small></span>
          </button>
        </>}
      </div>
      {!formOpen && <footer className="cm-address-sheet-footer"><Link href="/account/addresses" onClick={() => setOpen(false)}>Manage saved addresses</Link></footer>}
    </section>
  </div>{mapOpen && <DeliveryLocationPicker
    initialPoint={point ?? selected}
    initialLabel={addressText}
    initialLandmarkNote={note}
    initialAccuracy={locationAccuracy}
    onClose={() => setMapOpen(false)}
    onConfirm={chooseMapLocation}
  />}</>;
}

function AddressRow({ label, detail, selected, onClick }: { label: string; detail: string; selected: boolean; onClick: () => void }) {
  const Icon = label === "Home" ? HomeIcon : label === "Work" ? WorkIcon : label === "School" ? SchoolIcon : AddressPinIcon;
  return <button className={`cm-address-row ${selected ? "is-selected" : ""}`} type="button" onClick={onClick}>
    <span className="cm-address-row-icon"><Icon /></span>
    <span className="cm-address-row-copy"><strong>{label}</strong><small>{detail || "Saved delivery location"}</small></span>
    {selected && <span className="cm-address-row-check" aria-label="Selected">✓</span>}
  </button>;
}

function AddressPinIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></svg>;
}
function HomeIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11l9-8 9 8" /><path d="M5 10v10h14V10" /></svg>;
}
function WorkIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="7" width="18" height="13" rx="2" /><path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M3 13h18" /></svg>;
}
function SchoolIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 9l10-5 10 5-10 5z" /><path d="M6 11v5c0 1.5 3 3 6 3s6-1.5 6-3v-5" /></svg>;
}
function LocateIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3" /><circle cx="12" cy="12" r="8" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /></svg>;
}
function PlusIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>;
}
function CloseIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>;
}
function BackIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>;
}
