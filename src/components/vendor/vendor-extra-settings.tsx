"use client";

import Link from "next/link";
import Image from "next/image";
import { useEffect, useState } from "react";
import { uploadVendorDocument } from "@/lib/vendor-document-upload";
import { CategoryIcon } from "@/components/category-icon";
import { Loader } from "@/components/ui/loader";
import { zar } from "@/lib/money";
import { VendorCategoryManager } from "@/components/vendor/vendor-category-manager";

type Category = { id: string; name: string; parent_id: string | null; is_active: boolean };
type Profile = { businessName: string; description: string; mainCategoryId: string; categoryIds: string[]; email: string; shapId?: string };
type VendorMedia = { logoUrl: string | null; coverUrl: string | null };
type VendorDocuments = { idDocumentOnFile: boolean; selfieOnFile: boolean; idDocumentUrl: string | null; selfieUrl: string | null };
type Fulfilment = { acceptsDelivery: boolean; acceptsCollection: boolean; defaultPrepMinutes: number; minimumOrderCents: number; minimumOrderFloorCents: number; autoAccept: boolean; autoAcceptVolumeLimit: number; maxActiveOrders: number | null; ordersPaused?: boolean; livestock?: boolean };
type StoreDriver = { driverId: string; status: "pending" | "approved"; name: string; createdAt: string };
type StoreDelivery = { storeCode: string; usesOwnDrivers: boolean; approvedCount: number; drivers: StoreDriver[] };

export function VendorProfileSettings() {
  const [profile, setProfile] = useState<Profile>({ businessName: "", description: "", mainCategoryId: "", categoryIds: [], email: "", shapId: "" });
  const [media, setMedia] = useState<VendorMedia>({ logoUrl: null, coverUrl: null });
  const [documents, setDocuments] = useState<VendorDocuments>({ idDocumentOnFile: false, selfieOnFile: false, idDocumentUrl: null, selfieUrl: null });
  const [categories, setCategories] = useState<Category[]>([]);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState("");
  const [uploadingMedia, setUploadingMedia] = useState<"logo" | "cover" | "">("");
  const [storeDelivery, setStoreDelivery] = useState<StoreDelivery | null>(null);
  const mainCategories = categories.filter((category) => category.parent_id === null);
  const subcategories = categories.filter((category) => category.parent_id === profile.mainCategoryId);
  const selectedCategories = categories.filter((category) => profile.categoryIds.includes(category.id));

  useEffect(() => {
    void Promise.all([
      fetch("/api/vendor/settings/profile").then(async (response) => {
        const body = await response.json() as { profile?: Profile; categories?: Category[]; error?: string };
        if (!response.ok) throw new Error(body.error ?? "Could not load profile.");
        if (body.profile) setProfile(body.profile);
        setCategories(body.categories ?? []);
      }),
      fetch("/api/vendor/settings/documents", { cache: "no-store" }).then(async (response) => {
        const body = await response.json() as VendorDocuments & { error?: string };
        if (!response.ok) throw new Error(body.error ?? "Could not load identity documents.");
        setDocuments(body);
      }),
      fetch("/api/vendor/settings/media", { cache: "no-store" }).then(async (response) => {
        const body = await response.json() as VendorMedia & { error?: string };
        if (!response.ok) throw new Error(body.error ?? "Could not load shop images.");
        setMedia({ logoUrl: body.logoUrl, coverUrl: body.coverUrl });
      }),
      fetch("/api/vendor/store", { cache: "no-store" }).then(async (response) => {
        const body = await response.json() as StoreDelivery & { error?: string };
        if (!response.ok) throw new Error(body.error ?? "Could not load delivery drivers.");
        setStoreDelivery(body);
      }),
    ]).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load profile."));
  }, []);

  async function toggleOwnDrivers() {
    if (!storeDelivery) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const next = !storeDelivery.usesOwnDrivers;
      const response = await fetch("/api/vendor/store", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "toggle", usesOwnDrivers: next }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not update delivery settings.");
      setStoreDelivery((current) => current ? { ...current, usesOwnDrivers: next } : current);
      setMessage(next ? "Own-driver delivery enabled." : "Own-driver delivery disabled.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update delivery settings.");
    } finally {
      setBusy(false);
    }
  }

  async function reviewStoreDriver(driverId: string, approve: boolean) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/vendor/store", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "review", driverId, approve }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not update the driver.");
      const refresh = await fetch("/api/vendor/store", { cache: "no-store" });
      const refreshed = await refresh.json() as StoreDelivery & { error?: string };
      if (refresh.ok) setStoreDelivery(refreshed);
      setMessage(approve ? "Driver approved." : "Driver removed.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update the driver.");
    } finally {
      setBusy(false);
    }
  }

  async function copyStoreCode() {
    if (!storeDelivery?.storeCode) return;
    try {
      await navigator.clipboard.writeText(storeDelivery.storeCode);
      setMessage("Copied.");
    } catch {
      setError("Could not copy the Store ID.");
    }
  }

  async function uploadMedia(kind: "logo" | "cover", file?: File) {
    if (!file) return;
    setError("");
    setMessage("");
    setUploadingMedia(kind);
    try {
      const formData = new FormData();
      formData.set("kind", kind);
      formData.set("file", file);
      const response = await fetch("/api/vendor/settings/media", { method: "POST", body: formData });
      const body = await response.json() as VendorMedia & { error?: string; warning?: string | null };
      if (!response.ok) throw new Error(body.error ?? "Could not upload this image.");
      setMedia({ logoUrl: body.logoUrl, coverUrl: body.coverUrl });
      setMessage(body.warning ?? `${kind === "cover" ? "Cover image" : "Logo"} saved.`);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not upload this image."); }
    finally { setUploadingMedia(""); }
  }

  async function uploadDocument(kind: "id_document" | "selfie", file?: File) {
    if (!file) return;
    setError("");
    setMessage("");
    setUploading(kind);
    try {
      await uploadVendorDocument(kind, file);
      const refresh = await fetch("/api/vendor/settings/documents", { cache: "no-store" });
      const documentsBody = await refresh.json() as VendorDocuments & { error?: string };
      if (!refresh.ok) throw new Error(documentsBody.error ?? "Uploaded file, but could not refresh document status.");
      setDocuments(documentsBody);
      setMessage(kind === "id_document" ? "Identity document uploaded." : "Selfie uploaded.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not upload this file."); }
    finally { setUploading(""); }
  }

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
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm font-semibold">Main category<select className="field mt-1" required disabled value={profile.mainCategoryId}><option value="">Choose main category</option>{mainCategories.map((category) => <option key={category.id} value={category.id} disabled={!category.is_active}>{category.name}</option>)}</select><span className="mt-1 block text-xs font-normal text-[var(--muted)]">Your main category cannot be changed here. Contact admin to request a change.</span></label>
        <fieldset className="block text-sm font-semibold" disabled={!profile.mainCategoryId || subcategories.length === 0}>
          <legend>Subcategories <span className="font-normal text-[var(--muted)]">(choose one or more)</span></legend>
          <div className="mt-2 grid max-h-44 gap-2 overflow-y-auto rounded-lg border border-[var(--line)] p-3">
            {subcategories.length
              ? subcategories.map((category) => <label className="flex items-center gap-2 font-normal" key={category.id}>
                <input type="checkbox" checked={profile.categoryIds.includes(category.id)} disabled={!category.is_active} onChange={(event) => setProfile((current) => ({
                  ...current,
                  categoryIds: event.target.checked
                    ? [...current.categoryIds, category.id]
                    : current.categoryIds.filter((id) => id !== category.id),
                }))} />
                {category.is_active ? category.name : `${category.name} — Coming soon`}
              </label>)
              : <span className="font-normal text-[var(--muted)]">No subcategories</span>}
          </div>
        </fieldset>
      </div>
      <div className="flex items-center gap-2 text-sm text-[var(--muted)]"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[var(--bg)] text-[var(--primary-700)]"><CategoryIcon name={selectedCategories[0]?.name ?? mainCategories.find((category) => category.id === profile.mainCategoryId)?.name} className="h-5 w-5" /></span>{selectedCategories.map((category) => category.name).join(", ") || mainCategories.find((category) => category.id === profile.mainCategoryId)?.name || "Select your shop category"}</div>
      <label className="block text-sm font-semibold">Description<textarea className="field mt-1" rows={4} maxLength={500} value={profile.description} onChange={(event) => setProfile((current) => ({ ...current, description: event.target.value }))} /></label>
      <label className="block text-sm font-semibold">Email (optional, for statements only)<input className="field mt-1" type="email" maxLength={254} value={profile.email} onChange={(event) => setProfile((current) => ({ ...current, email: event.target.value }))} /></label>
      <label className="block text-sm font-semibold">PayShap ID
        <input className="field mt-1" maxLength={80} value={profile.shapId ?? ""} onChange={(event) => setProfile((current) => ({ ...current, shapId: event.target.value }))} placeholder="Your phone number or ShapID" />
        <span className="mt-1 block text-xs font-normal text-[var(--muted)]">Required in PayShap-only mode. Customers pay this ID directly.</span>
      </label>
      {storeDelivery && <section className="space-y-4 rounded-xl border border-[var(--line)] p-4">
        <div>
          <h2 className="font-bold">Delivery</h2>
          <p className="mt-1 text-sm text-[var(--text-2)]">Use your own approved delivery drivers instead of the platform driver pool.</p>
        </div>
        <label className="flex items-center justify-between gap-3 rounded-lg border border-[var(--line)] p-3">
          <span><strong>Use my own drivers</strong><small className="block text-[var(--text-2)]">{storeDelivery.usesOwnDrivers ? "Own-drivers delivery is enabled" : "Platform delivery is enabled"}</small></span>
          <input type="checkbox" checked={storeDelivery.usesOwnDrivers} disabled={busy} onChange={() => void toggleOwnDrivers()} />
        </label>
        <div className="flex items-center justify-between gap-3 rounded-lg bg-[var(--bg)] p-3">
          <span><small className="block text-[var(--text-2)]">Store ID</small><strong>{storeDelivery.storeCode}</strong></span>
          <button type="button" className="btn btn-secondary" onClick={() => void copyStoreCode()}>Copy</button>
        </div>
        {storeDelivery.usesOwnDrivers && storeDelivery.approvedCount === 0 && <p className="rounded-xl bg-[var(--warning-bg)] p-3 text-sm">No approved drivers yet. Orders will remain on the platform until a driver is approved.</p>}
        <div className="grid gap-2">
          {storeDelivery.drivers.map((driver) => <article key={driver.driverId} className="flex items-center justify-between gap-3 rounded-lg border border-[var(--line)] p-3">
            <span><strong>{driver.name}</strong><small className="block text-[var(--text-2)]">{driver.status === "approved" ? "Approved" : "Pending"}</small></span>
            <span className="flex gap-2">
              {driver.status === "pending" && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void reviewStoreDriver(driver.driverId, true)}>Approve</button>}
              <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void reviewStoreDriver(driver.driverId, false)}>{driver.status === "approved" ? "Remove" : "Reject"}</button>
            </span>
          </article>)}
          {storeDelivery.drivers.length === 0 && <p className="text-sm text-[var(--text-2)]">No drivers have requested to join this store.</p>}
        </div>
      </section>}
      <section className="space-y-4 rounded-xl border border-[var(--line)] p-4">
        <div><h2 className="font-bold">Shop images</h2><p className="mt-1 text-sm text-[var(--text-2)]">Your cover appears on the marketplace and storefront. Your logo helps customers recognize your shop. Use a JPEG, PNG or WebP image up to 5 MB.</p></div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm font-semibold">Cover image
            <div className="relative mt-2 aspect-[16/7] overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--bg)]">
              {media.coverUrl ? <Image src={media.coverUrl} alt={`${profile.businessName || "Shop"} cover`} fill sizes="(max-width: 640px) 100vw, 280px" unoptimized className="object-cover" /> : <span className="grid h-full place-items-center text-sm text-[var(--muted)]">No cover image yet</span>}
            </div>
            <input className="field mt-2" type="file" accept="image/jpeg,image/png,image/webp" disabled={Boolean(uploadingMedia)} onChange={(event) => { void uploadMedia("cover", event.target.files?.[0]); event.currentTarget.value = ""; }} />
          </label>
          <label className="block text-sm font-semibold">Shop logo
            <div className="mt-2 grid h-[calc((100vw-5rem)*.44)] max-h-[126px] min-h-[96px] place-items-center overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--bg)] sm:h-[126px]">
              {media.logoUrl ? <Image src={media.logoUrl} alt={`${profile.businessName || "Shop"} logo`} width={112} height={112} unoptimized className="h-full w-full object-contain p-2" /> : <span className="text-sm text-[var(--muted)]">No logo yet</span>}
            </div>
            <input className="field mt-2" type="file" accept="image/jpeg,image/png,image/webp" disabled={Boolean(uploadingMedia)} onChange={(event) => { void uploadMedia("logo", event.target.files?.[0]); event.currentTarget.value = ""; }} />
          </label>
        </div>
        {uploadingMedia && <Loader size={28} label={`Uploading ${uploadingMedia}…`} />}
      </section>
      <section className="space-y-4 rounded-xl border border-[var(--line)] p-4">
        <div><h2 className="font-bold">Identity verification (required before approval)</h2><p className="mt-1 text-sm text-[var(--text-2)]">Upload a clear government ID as a PDF or image, and a clear front-facing selfie. These private files are visible only to you and authorized Fetcha reviewers, and are kept until replaced or your vendor account is deleted.</p></div>
        <label className="block text-sm font-semibold">Government ID document (PDF or image)
          <input className="field mt-1" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" disabled={Boolean(uploading)} onChange={(event) => { void uploadDocument("id_document", event.target.files?.[0]); event.currentTarget.value = ""; }} />
        </label>
        <p className="text-xs text-[var(--muted)]">{documents.idDocumentOnFile ? "ID document on file." : "ID document required."} {documents.idDocumentUrl && <a className="font-bold underline" href={documents.idDocumentUrl} target="_blank" rel="noreferrer">View current file</a>}</p>
        <label className="block text-sm font-semibold">Front-facing selfie
          <input className="field mt-1" type="file" accept="image/jpeg,image/png,image/webp" capture="user" disabled={Boolean(uploading)} onChange={(event) => { void uploadDocument("selfie", event.target.files?.[0]); event.currentTarget.value = ""; }} />
        </label>
        <p className="text-xs text-[var(--muted)]">{documents.selfieOnFile ? "Selfie on file." : "A front-facing selfie is required."} {documents.selfieUrl && <a className="font-bold underline" href={documents.selfieUrl} target="_blank" rel="noreferrer">View current file</a>}</p>
        {uploading && <Loader size={28} label={`Uploading ${uploading === "id_document" ? "ID document" : "selfie"}…`} />}
      </section>
      {error && <p className="text-sm text-[var(--danger)]" role="alert">{error}</p>}
      {message && <p className="text-sm text-[var(--success)]" role="status">{message}</p>}
      <button aria-busy={busy} className="btn btn-primary w-full" disabled={busy}>{busy ? "Saving..." : "Save profile"}</button>
    </form>
    <VendorCategoryManager />
  </SettingsShell>;
}

export function VendorFulfilmentSettings() {
  const [settings, setSettings] = useState<Fulfilment>({ acceptsDelivery: true, acceptsCollection: true, defaultPrepMinutes: 20, minimumOrderCents: 4_000, minimumOrderFloorCents: 0, autoAccept: false, autoAcceptVolumeLimit: 5, maxActiveOrders: null });
  const [minimumOrderAmount, setMinimumOrderAmount] = useState("40.00");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void fetch("/api/vendor/settings/fulfilment").then(async (response) => {
      const body = await response.json() as { settings?: Fulfilment; error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not load fulfilment settings.");
      if (body.settings) {
        setSettings(body.settings);
        setMinimumOrderAmount((body.settings.minimumOrderCents / 100).toFixed(2));
      }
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
        body: JSON.stringify({ ...settings, minimumOrderCents: Math.round(Number(minimumOrderAmount) * 100) }),
      });
      const body = await response.json() as { error?: string; minimumOrderCents?: number };
      if (!response.ok) throw new Error(body.error ?? "Could not save fulfilment settings.");
      const savedMinimumOrderCents = body.minimumOrderCents;
      if (typeof savedMinimumOrderCents === "number") {
        setSettings((current) => ({ ...current, minimumOrderCents: savedMinimumOrderCents }));
        setMinimumOrderAmount((savedMinimumOrderCents / 100).toFixed(2));
      }
      setMessage("Fulfilment settings saved.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not save fulfilment settings."); }
    finally { setBusy(false); }
  }

  return <SettingsShell title="Delivery and collection">
    <form className="card space-y-5 p-5" onSubmit={(event) => void save(event)}>
      <fieldset className="vendor-fulfilment-control">
        <legend>How can customers order?</legend>
        <p>{settings.livestock ? "Live Stock shops must offer both delivery and collection." : "Choose whether customers can get orders delivered, collect them, or both."}</p>
        <div className="vendor-fulfilment-options" role="group" aria-label="Available fulfilment methods">
          <span
            className="vendor-fulfilment-indicator"
            style={{
              transform: `translateX(${settings.acceptsDelivery && settings.acceptsCollection ? 0 : settings.acceptsDelivery ? 100 : 200}%)`,
            }}
            aria-hidden="true"
          />
          {([
            { delivery: true, collection: true, label: "Both", description: "Delivery and collection" },
            { delivery: true, collection: false, label: "Delivery", description: "Delivery only" },
            { delivery: false, collection: true, label: "Collection", description: "Pickup only" },
          ] as const).map((option) => {
            const selected = settings.acceptsDelivery === option.delivery && settings.acceptsCollection === option.collection;
            return <button
              key={option.label}
              type="button"
              className={`vendor-fulfilment-option ${selected ? "is-selected" : ""}`}
              aria-pressed={selected}
              disabled={Boolean(settings.livestock && !selected)}
              onClick={() => setSettings((current) => ({
                ...current,
                acceptsDelivery: option.delivery,
                acceptsCollection: option.collection,
              }))}
            ><strong>{option.label}</strong><span>{option.description}</span></button>;
          })}
        </div>
      </fieldset>
      <label className="block text-sm font-semibold">Default preparation time<select className="field mt-1" value={settings.defaultPrepMinutes} onChange={(event) => setSettings((current) => ({ ...current, defaultPrepMinutes: Number(event.target.value) }))}>{[0, 10, 15, 20, 25, 30, 45, 60, 90, 120].map((minutes) => <option key={minutes} value={minutes}>{minutes === 0 ? "Ready now" : `${minutes} minutes`}</option>)}</select></label>
      <label className="block text-sm font-semibold">Minimum order amount (R)
        <input className="field mt-1" type="number" min={settings.minimumOrderFloorCents / 100} max="21474836.47" step="0.01" required value={minimumOrderAmount} onChange={(event) => setMinimumOrderAmount(event.target.value)} />
        <span className="mt-1 block text-xs font-normal text-[var(--muted)]">{settings.minimumOrderFloorCents > 0
          ? `Your group has a ${zar(settings.minimumOrderFloorCents)} minimum. You can set a higher shop minimum; the subtotal is based on item prices.`
          : "Set R0.00 for no minimum. The order minimum is based on your item subtotal."}</span>
      </label>
      <label className="flex items-center justify-between gap-4 font-semibold">Automatic order acceptance<input type="checkbox" checked={settings.autoAccept} onChange={(event) => setSettings((current) => ({ ...current, autoAccept: event.target.checked }))} /></label>
      <p className="text-sm text-[var(--muted)]">Eligible orders are accepted automatically only while your shop is open and below the volume threshold.</p>
      <label className="block text-sm font-semibold">Pause automatic acceptance after this many orders are being prepared
        <input className="field mt-1" type="number" min={1} max={500} required value={settings.autoAcceptVolumeLimit} onChange={(event) => setSettings((current) => ({ ...current, autoAcceptVolumeLimit: Number(event.target.value) }))} />
        <span className="mt-1 block text-xs font-normal text-[var(--muted)]">Orders still come into your queue; only automatic acceptance pauses until you have capacity.</span>
      </label>
      <label className="block text-sm font-semibold">Maximum incoming and active orders
        <select className="field mt-1" value={settings.maxActiveOrders ?? ""} onChange={(event) => setSettings((current) => ({ ...current, maxActiveOrders: event.target.value ? Number(event.target.value) : null }))}>
          <option value="">No maximum</option>
          {[1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 30, 50].map((limit) => <option key={limit} value={limit}>{limit} at a time</option>)}
        </select>
        <span className="mt-1 block text-xs font-normal text-[var(--muted)]">When reached, new checkouts are paused until an order is marked ready.</span>
      </label>
      {settings.ordersPaused && <p className="rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]">Orders are currently paused from your dashboard.</p>}
      {error && <p className="text-sm text-[var(--danger)]" role="alert">{error}</p>}
      {message && <p className="text-sm text-[var(--success)]" role="status">{message}</p>}
      <button aria-busy={busy} className="btn btn-primary w-full" disabled={busy}>{busy ? "Saving..." : "Save settings"}</button>
    </form>
  </SettingsShell>;
}

function SettingsShell({ title, children }: { title: string; children: React.ReactNode }) {
  return <main className="vendor-page vendor-settings-page mx-auto max-w-xl px-4 py-6 pb-32"><Link href="/vendor" className="font-bold text-[var(--primary-700)]">{"<"} Vendor home</Link><p className="vendor-page-kicker">Shop details</p><h1 className="my-5 text-3xl font-black">{title}</h1><p className="vendor-page-intro">Keep your shop information up to date so customers know what to expect.</p>{children}</main>;
}
