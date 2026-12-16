"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { uploadVendorDocument } from "@/lib/vendor-document-upload";
import { SOUTH_AFRICAN_ACCOUNT_TYPES } from "@/lib/vendor-banking";
import { useAccurateLocation } from "@/hooks/useAccurateLocation";
import { Loader } from "@/components/ui/loader";
import type { MapBounds, MapPoint, MapSelection } from "./vendor-location-map-picker";

const VendorLocationMapPicker = dynamic(() => import("./vendor-location-map-picker"), {
  ssr: false,
  loading: () => <Loader fullScreen label="Loading map…" />,
});

type Kind = "hours" | "location" | "bank";
type Hour = { dow: number; open_time: string; close_time: string; open: boolean };
type Location = { lat: string; lng: string; landmark: string; area: string; googlePlaceId: string | null };
type PaymentBank = { name: string; code: string };
const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const endpoint = (kind: Kind) => `/api/vendor/settings/${kind}`;
const defaultHours = (): Hour[] => days.map((_day, dow) => ({ dow, open_time: "09:00", close_time: "17:00", open: dow > 0 && dow < 6 }));

export function VendorSettingsForm({ kind }: { kind: Kind }) {
  const { locate, loading: locating } = useAccurateLocation();
  const [hours, setHours] = useState<Hour[]>(defaultHours);
  const [location, setLocation] = useState<Location>({ lat: "-24.2", lng: "29.5", landmark: "", area: "", googlePlaceId: null });
  const [locationConfirmed, setLocationConfirmed] = useState(false);
  const [locationAccuracy, setLocationAccuracy] = useState<number | null>(null);
  const [locationSource, setLocationSource] = useState<"search" | "gps" | "map_pin">("map_pin");
  const [locationSelection, setLocationSelection] = useState<{ mode: "pin" | "area"; areaBounds?: MapBounds }>({ mode: "pin" });
  const [mapPickerOpen, setMapPickerOpen] = useState(false);
  const [bank, setBank] = useState({ bankName: "", bankCode: "", accountType: "", accountHolder: "", accountNumber: "", branchCode: "", accountLast4: "" });
  const [banks, setBanks] = useState<PaymentBank[]>([]);
  const [banksLoading, setBanksLoading] = useState(false);
  const [bankProof, setBankProof] = useState({ onFile: false, url: null as string | null });
  const [uploadingProof, setUploadingProof] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const response = await fetch(endpoint(kind), { cache: "no-store" });
        const result = await response.json() as {
          error?: string;
          hours?: Omit<Hour, "open">[];
          location?: { lat: number; lng: number; landmark_note: string | null; location_confirmed_at: string | null; area_bounds: MapBounds | null; google_place_id: string | null; location_accuracy_m: number | null; location_capture_source: "search" | "gps" | "map_pin" | null } | null;
          area?: string;
          bank?: { bankName: string | null; bankCode: string | null; accountType: string | null; accountHolder: string | null; branchCode: string | null; accountLast4: string | null; bankProofOnFile?: boolean; bankProofUrl?: string | null } | null;
        };
        if (!response.ok) throw new Error(result.error ?? "Could not load settings.");
        if (!active) return;
        if (kind === "hours" && result.hours) {
          setHours(days.map((_day, dow) => {
            const saved = result.hours?.find((hour) => hour.dow === dow);
            return { dow, open: Boolean(saved), open_time: saved?.open_time.slice(0, 5) ?? "09:00", close_time: saved?.close_time.slice(0, 5) ?? "17:00" };
          }));
        } else if (kind === "location" && result.location) {
          setLocation({ lat: String(result.location.lat), lng: String(result.location.lng), landmark: result.location.landmark_note ?? "", area: result.area ?? "", googlePlaceId: result.location.google_place_id });
          setLocationConfirmed(Boolean(result.location.location_confirmed_at));
          setLocationAccuracy(result.location.location_accuracy_m);
          setLocationSource(result.location.location_capture_source ?? "map_pin");
          setLocationSelection(result.location.area_bounds
            ? { mode: "area", areaBounds: result.location.area_bounds }
            : { mode: "pin" });
        } else if (kind === "bank" && result.bank) {
          setBank({ bankName: result.bank.bankName ?? "", bankCode: result.bank.bankCode ?? "", accountType: result.bank.accountType ?? "", accountHolder: result.bank.accountHolder ?? "", accountNumber: "", branchCode: result.bank.branchCode ?? "", accountLast4: result.bank.accountLast4 ?? "" });
          setBankProof({ onFile: Boolean(result.bank.bankProofOnFile), url: result.bank.bankProofUrl ?? null });
        }
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : "Could not load settings.");
      }
    })();
    return () => { active = false; };
  }, [kind]);

  useEffect(() => {
    if (kind !== "bank") return;
    let active = true;
    setBanksLoading(true);
    void fetch("/api/payments/banks", { cache: "no-store" }).then(async (response) => {
      const result = await response.json() as { banks?: PaymentBank[]; error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not load payout banks.");
      if (active) setBanks(result.banks ?? []);
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : "Could not load payout banks.");
    }).finally(() => {
      if (active) setBanksLoading(false);
    });
    return () => { active = false; };
  }, [kind]);

  function setHour(dow: number, changes: Partial<Hour>) {
    setHours((current) => current.map((hour) => hour.dow === dow ? { ...hour, ...changes } : hour));
  }

  async function uploadBankProof(file?: File) {
    if (!file) return;
    setError("");
    setMessage("");
    setUploadingProof(true);
    try {
      await uploadVendorDocument("bank_proof", file);
      const refresh = await fetch("/api/vendor/settings/documents", { cache: "no-store" });
      const documents = await refresh.json() as { error?: string; bankProofOnFile?: boolean; bankProofUrl?: string | null };
      if (!refresh.ok) throw new Error(documents.error ?? "Uploaded proof, but could not refresh its status.");
      setBankProof({ onFile: Boolean(documents.bankProofOnFile), url: documents.bankProofUrl ?? null });
      setMessage("Proof of account uploaded.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not upload proof of account."); }
    finally { setUploadingProof(false); }
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setMessage("");
    setBusy(true);
    try {
      let payload: unknown;
      if (kind === "hours") {
        const schedule = hours.filter((hour) => hour.open).map(({ dow, open_time, close_time }) => ({ dow, open_time, close_time }));
        if (!schedule.length) throw new Error("Choose at least one open day.");
        payload = { hours: schedule };
      } else if (kind === "location") {
        if (!locationConfirmed) throw new Error("Confirm the pickup pin on satellite view before saving.");
        if (locationSource === "gps" && (locationAccuracy ?? Infinity) > 30) {
          throw new Error("GPS accuracy is over 30 m. Move and confirm the pin on satellite view before saving.");
        }
        payload = {
          lat: Number(location.lat),
          lng: Number(location.lng),
          landmark: location.landmark,
          area: location.area,
          mode: locationSelection.mode,
          areaBounds: locationSelection.mode === "area" ? locationSelection.areaBounds : null,
          googlePlaceId: location.googlePlaceId,
          locationAccuracyM: locationAccuracy === null ? null : Math.ceil(locationAccuracy),
          locationSource,
          satelliteConfirmed: locationConfirmed,
        };
      } else {
        payload = { bankName: bank.bankName, bankCode: bank.bankCode, accountType: bank.accountType, accountHolder: bank.accountHolder, accountNumber: bank.accountNumber, branchCode: bank.branchCode };
      }

      const response = await fetch(endpoint(kind), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not save settings.");
      setMessage(kind === "location" && locationSelection.mode === "area" ? "Pickup location and operating area saved." : kind === "bank" ? "Payout bank details saved." : "Settings saved.");
      if (kind === "bank") setBank((current) => ({ ...current, accountLast4: current.accountNumber.slice(-4), accountNumber: "" }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save settings.");
    } finally {
      setBusy(false);
    }
  }

  async function handleUseCurrentLocation() {
    setError("");
    try {
      const current = await locate();
      setLocation((value) => ({ ...value, lat: String(current.lat), lng: String(current.lng) }));
      setLocationAccuracy(current.accuracy);
      setLocationSource("gps");
      setLocationConfirmed(false);
      setLocationSelection({ mode: "pin" });
      setMapPickerOpen(true);
      if (current.accuracy > 30) setMessage("GPS accuracy is over 30 m. Move the map to your exact spot and confirm the pin in satellite view.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not read your location. Allow access or set the pin on the map.");
    }
  }

  function applyMapSelection(selection: MapSelection) {
    setLocation((current) => ({ ...current, lat: String(selection.lat), lng: String(selection.lng) }));
    setLocationConfirmed(true);
    setLocationAccuracy(selection.accuracy);
    setLocationSource(selection.source);
    setLocationSelection(selection.mode === "area"
      ? { mode: "area", areaBounds: selection.areaBounds }
      : { mode: "pin" });
    setMapPickerOpen(false);
    setError("");
    setMessage("Map selection ready. Save settings to confirm it.");
  }

  const latitude = Number(location.lat);
  const longitude = Number(location.lng);
  const mapCenter: MapPoint = {
    lat: Number.isFinite(latitude) && Math.abs(latitude) <= 90 ? latitude : -24.2,
    lng: Number.isFinite(longitude) && Math.abs(longitude) <= 180 ? longitude : 29.5,
  };

  return <><Link href="/vendor" className="text-sm font-bold text-[var(--primary-700)]">{"<"} Vendor home</Link><form className="card mt-4 space-y-4 p-5" onSubmit={save}>
    {kind === "hours" && <><p className="text-sm text-[var(--text-2)]">Choose the days and hours you accept orders. Closing time must be later than opening time.</p>{hours.map((hour) => <div key={hour.dow} className="grid items-center gap-2 border-b border-[var(--line)] py-3 sm:grid-cols-[1fr_auto_auto]"><label className="flex items-center gap-3 font-semibold"><input type="checkbox" checked={hour.open} onChange={(event) => setHour(hour.dow, { open: event.target.checked })} className="h-5 w-5 accent-[var(--primary-600)]" />{days[hour.dow]}</label>{hour.open && <><label className="text-sm">Opens<input className="field mt-1" type="time" required value={hour.open_time} onChange={(event) => setHour(hour.dow, { open_time: event.target.value })} /></label><label className="text-sm">Closes<input className="field mt-1" type="time" required value={hour.close_time} onChange={(event) => setHour(hour.dow, { close_time: event.target.value })} /></label></>}</div>)}</>}
    {kind === "location" && <>
      <p className="text-sm text-[var(--text-2)]">Set a pickup pin or draw your operating area. Customers see the public area and pickup directions, not your exact pin or boundary.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <button type="button" className="btn btn-primary w-full" onClick={() => setMapPickerOpen(true)}>Choose pin or draw area on map</button>
        <button type="button" className="btn btn-secondary w-full" aria-busy={locating} disabled={locating} onClick={() => void handleUseCurrentLocation()}>{locating ? "Finding location…" : "Use my current location"}</button>
      </div>
      {locationConfirmed && <p className="rounded-xl bg-[var(--success-bg)] p-3 text-sm text-[var(--success)]">{locationSelection.mode === "area" ? "Operating area box selected." : "Pickup pin selected."}{Number.isFinite(latitude) && Number.isFinite(longitude) ? ` ${Number(latitude.toFixed(5))}, ${Number(longitude.toFixed(5))}` : ""}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-semibold">Latitude<input className="field mt-1" type="number" step="any" min="-90" max="90" required value={location.lat} onChange={(event) => { setLocation((current) => ({ ...current, lat: event.target.value })); setLocationConfirmed(false); setLocationSelection({ mode: "pin" }); }} /></label>
        <label className="text-sm font-semibold">Longitude<input className="field mt-1" type="number" step="any" min="-180" max="180" required value={location.lng} onChange={(event) => { setLocation((current) => ({ ...current, lng: event.target.value })); setLocationConfirmed(false); setLocationSelection({ mode: "pin" }); }} /></label>
      </div>
      <label className="block text-sm font-semibold">Area shown to customers<input className="field mt-1" required minLength={2} maxLength={60} value={location.area} onChange={(event) => setLocation((current) => ({ ...current, area: event.target.value }))} placeholder="e.g. Lebowakgomo Zone A" /></label>
      <label className="block text-sm font-semibold">Pickup directions or landmark<textarea className="field mt-1" required minLength={2} maxLength={200} rows={3} value={location.landmark} onChange={(event) => setLocation((current) => ({ ...current, landmark: event.target.value }))} placeholder="Gate, landmark or directions" /></label>
    </>}
    {kind === "bank" && <><p className="text-sm text-[var(--text-2)]">Bank account numbers are encrypted before storage. Only the last four digits are shown. Payouts use Paystack and require the account-holder name and matching bank.</p>{bank.accountLast4 && <p className="rounded-xl bg-[var(--success-bg)] p-3 text-sm text-[var(--success)]">Saved account ending in {bank.accountLast4}.</p>}<label className="block text-sm font-semibold">Bank<select className="field mt-1" required value={bank.bankCode} onChange={(event) => { const selectedBank = banks.find((candidate) => candidate.code === event.target.value); setBank({ ...bank, bankCode: selectedBank?.code ?? "", bankName: selectedBank?.name ?? "" }); }}><option value="">Choose your bank</option>{banks.map((candidate) => <option key={candidate.code} value={candidate.code}>{candidate.name}</option>)}</select></label>{banksLoading ? <Loader size={28} label="Loading supported payout banks…" /> : !banks.length && !error ? <p className="text-xs text-[var(--muted)]">No payout banks are available right now.</p> : null}<label className="block text-sm font-semibold">Account type<select className="field mt-1" required value={bank.accountType} onChange={(event) => setBank({ ...bank, accountType: event.target.value })}><option value="">Choose an account type</option>{SOUTH_AFRICAN_ACCOUNT_TYPES.map((accountType) => <option key={accountType} value={accountType}>{accountType}</option>)}</select></label><label className="block text-sm font-semibold">Account holder<input className="field mt-1" required minLength={2} maxLength={80} value={bank.accountHolder} onChange={(event) => setBank({ ...bank, accountHolder: event.target.value })} /></label><label className="block text-sm font-semibold">Account number<input className="field mt-1" type="password" inputMode="numeric" autoComplete="new-password" required minLength={6} maxLength={20} value={bank.accountNumber} onChange={(event) => setBank({ ...bank, accountNumber: event.target.value.replace(/\D/g, "").slice(0, 20) })} /></label><label className="block text-sm font-semibold">Branch code<input className="field mt-1" inputMode="numeric" autoComplete="off" required minLength={3} maxLength={10} value={bank.branchCode} onChange={(event) => setBank({ ...bank, branchCode: event.target.value.replace(/\D/g, "").slice(0, 10) })} /></label><section className="rounded-xl border border-[var(--line)] p-4"><h2 className="font-bold">Proof of account (required before approval)</h2><p className="mt-1 text-sm text-[var(--text-2)]">Upload a recent bank confirmation letter or statement as a PDF or image. It is kept until replaced or your vendor account is deleted.</p><input className="field mt-3" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" disabled={uploadingProof} onChange={(event) => { void uploadBankProof(event.target.files?.[0]); event.currentTarget.value = ""; }} />{uploadingProof && <Loader size={24} label="Uploading proof of account…" /> }<p className="mt-2 text-xs text-[var(--muted)]">{bankProof.onFile ? "Proof of account on file." : "Proof of account required."} {bankProof.url && <a className="font-bold underline" href={bankProof.url} target="_blank" rel="noreferrer">View current file</a>}</p></section></>}
    {error && <p role="alert" className="rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]">{error}</p>}
    {message && <p role="status" className="rounded-xl bg-[var(--success-bg)] p-3 text-sm text-[var(--success)]">{message}</p>}
    <button aria-busy={busy || (kind === "bank" && uploadingProof)} className="btn btn-primary w-full" disabled={busy || (kind === "bank" && uploadingProof)}>{busy ? "Saving…" : uploadingProof && kind === "bank" ? "Uploading proof…" : "Save settings"}</button>
  </form>
  {kind === "location" && mapPickerOpen && <VendorLocationMapPicker
    initialCenter={mapCenter}
    initialPin={locationConfirmed && locationSelection.mode === "pin" ? mapCenter : null}
    initialAreaBounds={locationSelection.mode === "area" ? locationSelection.areaBounds ?? null : null}
    initialAccuracy={locationAccuracy}
    onClose={() => setMapPickerOpen(false)}
    onConfirm={applyMapSelection}
  />}
  </>;
}
