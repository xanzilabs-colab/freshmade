"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type Category = { id: string; name: string; emoji: string | null };
type Profile = { businessName: string; description: string; categoryId: string; email: string; idDocumentOnFile: boolean };
type Fulfilment = { acceptsDelivery: boolean; acceptsCollection: boolean; defaultPrepMinutes: number; autoAccept: boolean };

export function VendorProfileSettings() {
  const [profile, setProfile] = useState<Profile>({ businessName: "", description: "", categoryId: "", email: "", idDocumentOnFile: false });
  const [categories, setCategories] = useState<Category[]>([]);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void fetch("/api/vendor/settings/profile").then(async (response) => {
      const body = await response.json() as { profile?: Profile; categories?: Category[]; error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not load profile.");
      if (body.profile) setProfile(body.profile);
      setCategories(body.categories ?? []);
    }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load profile."));
  }, []);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/vendor/settings/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(profile),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not save profile.");
      setMessage("Profile saved.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not save profile."); }
    finally { setBusy(false); }
  }

  return <SettingsShell title="Business profile">
    <form className="card space-y-4 p-5" onSubmit={(event) => void save(event)}>
      <label className="block text-sm font-semibold">Business name<input className="field mt-1" required minLength={2} maxLength={60} value={profile.businessName} onChange={(event) => setProfile((current) => ({ ...current, businessName: event.target.value }))} /></label>
      <label className="block text-sm font-semibold">Category<select className="field mt-1" required value={profile.categoryId} onChange={(event) => setProfile((current) => ({ ...current, categoryId: event.target.value }))}><option value="">Choose category</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.emoji ? `${category.emoji} ` : ""}{category.name}</option>)}</select></label>
      <label className="block text-sm font-semibold">Description<textarea className="field mt-1" rows={4} maxLength={500} value={profile.description} onChange={(event) => setProfile((current) => ({ ...current, description: event.target.value }))} /></label>
      <label className="block text-sm font-semibold">Email (optional, for statements only)<input className="field mt-1" type="email" maxLength={254} value={profile.email} onChange={(event) => setProfile((current) => ({ ...current, email: event.target.value }))} /></label>
      <p className="rounded-xl bg-[var(--info-bg)] p-3 text-sm text-[var(--info)]">Identity document: {profile.idDocumentOnFile ? "on file" : "not on file"}. Document verification is handled by Freshamade support.</p>
      {error && <p className="text-sm text-[var(--danger)]" role="alert">{error}</p>}
      {message && <p className="text-sm text-[var(--success)]" role="status">{message}</p>}
      <button className="btn btn-primary w-full" disabled={busy}>{busy ? "Saving..." : "Save profile"}</button>
    </form>
  </SettingsShell>;
}

export function VendorFulfilmentSettings() {
  const [settings, setSettings] = useState<Fulfilment>({ acceptsDelivery: true, acceptsCollection: true, defaultPrepMinutes: 20, autoAccept: false });
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void fetch("/api/vendor/settings/fulfilment").then(async (response) => {
      const body = await response.json() as { settings?: Fulfilment; error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not load fulfilment settings.");
      if (body.settings) setSettings(body.settings);
    }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load fulfilment settings."));
  }, []);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/vendor/settings/fulfilment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settings),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not save fulfilment settings.");
      setMessage("Fulfilment settings saved.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not save fulfilment settings."); }
    finally { setBusy(false); }
  }

  return <SettingsShell title="Delivery and collection">
    <form className="card space-y-5 p-5" onSubmit={(event) => void save(event)}>
      <label className="flex items-center justify-between gap-4 font-semibold">Accept delivery orders<input type="checkbox" checked={settings.acceptsDelivery} onChange={(event) => setSettings((current) => ({ ...current, acceptsDelivery: event.target.checked }))} /></label>
      <label className="flex items-center justify-between gap-4 font-semibold">Accept collection orders<input type="checkbox" checked={settings.acceptsCollection} onChange={(event) => setSettings((current) => ({ ...current, acceptsCollection: event.target.checked }))} /></label>
      <label className="block text-sm font-semibold">Default preparation time<select className="field mt-1" value={settings.defaultPrepMinutes} onChange={(event) => setSettings((current) => ({ ...current, defaultPrepMinutes: Number(event.target.value) }))}>{[0, 10, 15, 20, 25, 30, 45, 60, 90, 120].map((minutes) => <option key={minutes} value={minutes}>{minutes === 0 ? "Ready now" : `${minutes} minutes`}</option>)}</select></label>
      <label className="flex items-center justify-between gap-4 font-semibold">Automatic order acceptance<input type="checkbox" checked={settings.autoAccept} onChange={(event) => setSettings((current) => ({ ...current, autoAccept: event.target.checked }))} /></label>
      <p className="text-sm text-[var(--muted)]">Automatic acceptance moves eligible orders into preparation without waiting for a manual tap.</p>
      {error && <p className="text-sm text-[var(--danger)]" role="alert">{error}</p>}
      {message && <p className="text-sm text-[var(--success)]" role="status">{message}</p>}
      <button className="btn btn-primary w-full" disabled={busy}>{busy ? "Saving..." : "Save settings"}</button>
    </form>
  </SettingsShell>;
}

function SettingsShell({ title, children }: { title: string; children: React.ReactNode }) {
  return <main className="mx-auto max-w-xl px-4 py-6 pb-32"><Link href="/vendor" className="font-bold text-[var(--primary-700)]">← Vendor home</Link><h1 className="my-5 text-3xl font-black">{title}</h1>{children}</main>;
}
