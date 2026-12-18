"use client";

import { useEffect, useState } from "react";

type Placement = {
  id: string;
  booking_tab: string;
  placement_type: string;
  anchor_section_id: string;
  anchor_position: "inside" | "after";
  max_advertisers: number;
  rotation_seconds: number;
  max_daily_impressions: number;
  price_per_day_cents: number;
  is_enabled: boolean;
};
type Section = { id: string; display_order: number; is_enabled: boolean };
type Price = { id: string; type: string; duration_days: number | null; price_cents: number; is_bundle: boolean; is_active: boolean };
type Discount = { id: string; type: string; discount_from_days: number; discount_percent: number; is_active: boolean };
type Snapshot = { section_id: string; zone_id: string; card_ids: string[]; captured_at: string };
type Booking = {
  id: string;
  vendor_id: string;
  type: string;
  duration_days: number;
  price_cents: number;
  payment_method: string;
  payment_status: string;
  status: string;
  starts_at: string | null;
  ends_at: string | null;
  created_at: string;
  vendors?: { business_name?: string } | { business_name?: string }[] | null;
};
type Settings = { placements: Placement[]; sections: Section[]; pricing: Price[]; discounts: Discount[]; snapshots: Snapshot[]; bookings: Booking[] };

const SECTION_LABELS: Record<string, string> = {
  hero: "Hero carousel",
  quick_picks: "Quick picks",
  popular_near_you: "Popular near you",
  featured_stores: "Featured stores",
  current_offers: "Current offers",
  mid_banner_anchor: "Mid-page banner anchor",
  featured_partner: "Featured partner spotlight",
  food_near_you: "Food near you",
  kotas_near_you: "Kotas near you",
  sponsored_strip_anchor: "Sponsored strip anchor",
  from_local_menus: "From local menus",
  wings: "Wings",
  sponsored_collection_anchor: "Sponsored collection anchor",
  fresh_bakes: "Fresh bakes",
  service_cards: "Service cards",
  gardens_local_market: "Gardens and local market",
  all_stores: "All stores",
};

const TYPE_LABELS: Record<string, string> = {
  featured_store_card: "Featured store card",
  sponsored_product: "Sponsored product",
  sponsored_collection: "Sponsored collection",
};

function money(cents: number) {
  return `R${(cents / 100).toFixed(2)}`;
}

function bookingStatus(status: string) {
  return status.replaceAll("_", " ");
}

function vendorName(booking: Booking) {
  const vendor = Array.isArray(booking.vendors) ? booking.vendors[0] : booking.vendors;
  return vendor?.business_name ?? booking.vendor_id;
}

export function AdminCampaignSettings() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [placements, setPlacements] = useState<Placement[]>([]);
  const [sections, setSections] = useState<Section[]>([]);
  const [pricing, setPricing] = useState<Price[]>([]);
  const [discounts, setDiscounts] = useState<Discount[]>([]);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function load() {
    const response = await fetch("/api/admin/campaign-settings", { cache: "no-store" });
    const body = await response.json() as Settings & { error?: string };
    if (!response.ok) throw new Error(body.error ?? "Could not load campaign settings.");
    setSettings(body);
    setPlacements(body.placements);
    setSections(body.sections);
    setPricing(body.pricing);
    setDiscounts(body.discounts);
  }

  useEffect(() => {
    void load().catch((reason) => setError(reason instanceof Error ? reason.message : "Could not load campaign settings."));
  }, []);

  function reasonFor(key: string) {
    return reasons[key] ?? "";
  }

  async function save(payload: Record<string, unknown>, key: string) {
    const reason = reasonFor(key).trim();
    if (reason.length < 3) {
      setError("Enter a reason for this change (at least 3 characters).");
      return;
    }
    setBusy(key);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/campaign-settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, reason }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not save campaign settings.");
      setMessage("Campaign setting saved and audited.");
      setReasons((current) => ({ ...current, [key]: "" }));
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save campaign settings.");
    } finally {
      setBusy("");
    }
  }

  function updatePlacement(id: string, patch: Partial<Placement>) {
    setPlacements((current) => current.map((item) => item.id === id ? { ...item, ...patch } : item));
  }

  function moveSection(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= sections.length) return;
    setSections((current) => {
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  async function moderateBooking(booking: Booking, action: "approve_booking" | "reject_booking") {
    const key = `booking:${booking.id}`;
    if (action === "reject_booking" && !window.confirm(`Reject ${vendorName(booking)}'s ${TYPE_LABELS[booking.type] ?? booking.type} booking?`)) return;
    await save({ action, bookingId: booking.id, reason: reasonFor(key) }, key);
  }

  if (!settings) return <main className="admin-main"><p className="card p-5">Loading campaign settings…</p></main>;
  const latestSnapshotBySection = new Map<string, Snapshot>();
  for (const snapshot of settings.snapshots) {
    if (!latestSnapshotBySection.has(snapshot.section_id)) latestSnapshotBySection.set(snapshot.section_id, snapshot);
  }
  const pendingBookings = settings.bookings.filter((booking) => booking.status === "pending_review");

  return <main className="admin-main grid gap-8">
    <header><h1 className="text-3xl font-black">Campaign settings</h1><p className="mt-2 text-[var(--text-2)]">Control campaign slots, homepage order, shop visibility pricing, and snapshots.</p></header>
    {error && <p role="alert" className="rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]">{error}</p>}
    {message && <p role="status" className="rounded-xl bg-[var(--success-bg)] p-3 text-sm text-[var(--success)]">{message}</p>}

    <section className="grid gap-4">
      <div><h2 className="text-xl font-black">Campaign placements</h2><p className="text-sm text-[var(--text-2)]">Disabled placements are hidden from vendors and customers.</p></div>
      {placements.map((placement) => <article key={placement.id} className="card grid gap-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h3 className="font-black">{placement.placement_type.replaceAll("_", " ")}</h3><p className="text-sm text-[var(--text-2)]">{placement.booking_tab.replaceAll("_", " ")} · {placement.id}</p></div>
          <label className="flex items-center gap-2 text-sm font-bold"><input type="checkbox" checked={placement.is_enabled} onChange={(event) => updatePlacement(placement.id, { is_enabled: event.target.checked })} /> Enabled</label>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="grid gap-1 text-sm font-bold">Anchor section
            <select className="rounded-lg border p-2" value={placement.anchor_section_id} onChange={(event) => updatePlacement(placement.id, { anchor_section_id: event.target.value })}>
              {Object.entries(SECTION_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-sm font-bold">Position
            <select className="rounded-lg border p-2" value={placement.anchor_position} onChange={(event) => updatePlacement(placement.id, { anchor_position: event.target.value as "inside" | "after" })}>
              <option value="inside">Inside section</option><option value="after">After section</option>
            </select>
          </label>
          <label className="grid gap-1 text-sm font-bold">Maximum advertisers<input className="rounded-lg border p-2" type="number" min={1} max={20} value={placement.max_advertisers} onChange={(event) => updatePlacement(placement.id, { max_advertisers: Number(event.target.value) })} /></label>
          <label className="grid gap-1 text-sm font-bold">Rotation (seconds)<input className="rounded-lg border p-2" type="number" min={0} max={60} value={placement.rotation_seconds} onChange={(event) => updatePlacement(placement.id, { rotation_seconds: Number(event.target.value) })} /></label>
          <label className="grid gap-1 text-sm font-bold">Daily impression cap<input className="rounded-lg border p-2" type="number" min={1} max={1000000} value={placement.max_daily_impressions} onChange={(event) => updatePlacement(placement.id, { max_daily_impressions: Number(event.target.value) })} /></label>
          {placement.booking_tab === "campaigns" && <label className="grid gap-1 text-sm font-bold">Price per day (cents)<input className="rounded-lg border p-2" type="number" min={0} value={placement.price_per_day_cents} onChange={(event) => updatePlacement(placement.id, { price_per_day_cents: Number(event.target.value) })} /></label>}
        </div>
        <label className="grid gap-1 text-sm font-bold">Reason for change<input className="rounded-lg border p-2 font-normal" value={reasonFor(`placement:${placement.id}`)} onChange={(event) => setReasons((current) => ({ ...current, [`placement:${placement.id}`]: event.target.value }))} /></label>
        <button type="button" className="btn btn-primary justify-self-start" disabled={Boolean(busy)} onClick={() => void save({
          action: "save_placement",
          id: placement.id,
          anchorSectionId: placement.anchor_section_id,
          anchorPosition: placement.anchor_position,
          maxAdvertisers: placement.max_advertisers,
          rotationSeconds: placement.rotation_seconds,
          maxDailyImpressions: placement.max_daily_impressions,
          pricePerDayCents: placement.price_per_day_cents,
          isEnabled: placement.is_enabled,
        }, `placement:${placement.id}`)}>{busy === `placement:${placement.id}` ? "Saving…" : "Save placement"}</button>
      </article>)}
    </section>

    <section className="grid gap-4">
      <div><h2 className="text-xl font-black">Homepage section order</h2><p className="text-sm text-[var(--text-2)]">Use the arrows to reorder. Each section change requires an audit reason.</p></div>
      <div className="card grid gap-2 p-4">
        {sections.map((section, index) => <div key={section.id} className="flex flex-wrap items-center gap-3 border-b border-[var(--line)] py-2 last:border-0">
          <span className="w-8 font-bold">{index + 1}.</span><strong className="min-w-52 flex-1">{SECTION_LABELS[section.id] ?? section.id}</strong>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={section.is_enabled} onChange={(event) => setSections((current) => current.map((item) => item.id === section.id ? { ...item, is_enabled: event.target.checked } : item))} /> Enabled</label>
          <button type="button" aria-label={`Move ${section.id} up`} className="btn btn-secondary" disabled={index === 0} onClick={() => moveSection(index, -1)}>↑</button>
          <button type="button" aria-label={`Move ${section.id} down`} className="btn btn-secondary" disabled={index === sections.length - 1} onClick={() => moveSection(index, 1)}>↓</button>
            <label className="grid gap-1 text-xs font-bold">Reason<input className="rounded-lg border p-2 font-normal" value={reasonFor(`section:${section.id}`)} onChange={(event) => setReasons((current) => ({ ...current, [`section:${section.id}`]: event.target.value }))} /></label>
          <button type="button" className="btn btn-secondary" disabled={Boolean(busy)} onClick={() => void save({ action: "save_section", id: section.id, isEnabled: section.is_enabled }, `section:${section.id}`)}>Save enabled state</button>
        </div>)}
        <label className="grid gap-1 pt-3 text-sm font-bold">Reason for reorder<input className="rounded-lg border p-2 font-normal" value={reasonFor("sections-order")} onChange={(event) => setReasons((current) => ({ ...current, "sections-order": event.target.value }))} /></label>
        <button type="button" className="btn btn-primary justify-self-start" disabled={Boolean(busy)} onClick={() => void save({ action: "reorder_sections", sectionIds: sections.map((section) => section.id) }, "sections-order")}>Save homepage order</button>
      </div>
    </section>

    <section className="grid gap-4">
      <div><h2 className="text-xl font-black">Shop visibility pricing</h2><p className="text-sm text-[var(--text-2)]">Prices are stored in cents. Inactive prices are not offered to vendors.</p></div>
      {pricing.map((item) => <article key={item.id} className="card grid gap-3 p-4 sm:grid-cols-[1fr_auto_auto_auto] sm:items-end">
        <div><strong>{TYPE_LABELS[item.type] ?? item.type}</strong><p className="text-sm text-[var(--text-2)]">{item.duration_days === null ? "Custom daily rate (8+ days)" : `${item.duration_days} days${item.is_bundle ? " · bundle" : ""}`}</p></div>
        <label className="grid gap-1 text-sm font-bold">Price (cents)<input className="rounded-lg border p-2" type="number" min={0} value={item.price_cents} onChange={(event) => setPricing((current) => current.map((row) => row.id === item.id ? { ...row, price_cents: Number(event.target.value) } : row))} /></label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={item.is_active} onChange={(event) => setPricing((current) => current.map((row) => row.id === item.id ? { ...row, is_active: event.target.checked } : row))} /> Active</label>
        <button type="button" className="btn btn-primary" disabled={Boolean(busy)} onClick={() => void save({ action: "save_pricing", id: item.id, priceCents: item.price_cents, isActive: item.is_active }, `pricing:${item.id}`)}>Save</button>
        <label className="grid gap-1 text-sm font-bold sm:col-span-4">Reason<input className="rounded-lg border p-2 font-normal" value={reasonFor(`pricing:${item.id}`)} onChange={(event) => setReasons((current) => ({ ...current, [`pricing:${item.id}`]: event.target.value }))} /></label>
      </article>)}
      <h3 className="mt-3 text-lg font-black">Custom-duration discounts</h3>
      {discounts.map((tier) => <article key={tier.id} className="card grid gap-3 p-4 sm:grid-cols-[1fr_auto_auto_auto] sm:items-end">
        <div><strong>{TYPE_LABELS[tier.type] ?? tier.type}</strong><p className="text-sm text-[var(--text-2)]">From {tier.discount_from_days} days</p></div>
        <label className="grid gap-1 text-sm font-bold">Discount %<input className="rounded-lg border p-2" type="number" min={0} max={100} step="0.01" value={tier.discount_percent} onChange={(event) => setDiscounts((current) => current.map((item) => item.id === tier.id ? { ...item, discount_percent: Number(event.target.value) } : item))} /></label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={tier.is_active} onChange={(event) => setDiscounts((current) => current.map((item) => item.id === tier.id ? { ...item, is_active: event.target.checked } : item))} /> Active</label>
        <button type="button" className="btn btn-primary" disabled={Boolean(busy)} onClick={() => void save({ action: "save_discount", id: tier.id, discountPercent: tier.discount_percent, isActive: tier.is_active }, `discount:${tier.id}`)}>Save</button>
        <label className="grid gap-1 text-sm font-bold sm:col-span-4">Reason<input className="rounded-lg border p-2 font-normal" value={reasonFor(`discount:${tier.id}`)} onChange={(event) => setReasons((current) => ({ ...current, [`discount:${tier.id}`]: event.target.value }))} /></label>
      </article>)}
    </section>

    <section className="grid gap-4">
      <div><h2 className="text-xl font-black">Shop visibility bookings</h2><p className="text-sm text-[var(--text-2)]">Paid bookings start only after approval.</p></div>
      {pendingBookings.length ? pendingBookings.map((booking) => <article key={booking.id} className="card flex flex-wrap items-center justify-between gap-3 p-4">
        <div><strong>{vendorName(booking)}</strong><p>{TYPE_LABELS[booking.type] ?? booking.type} · {booking.duration_days} days · {money(booking.price_cents)} · {booking.payment_method} paid</p></div>
        <label className="grid min-w-64 flex-1 gap-1 text-xs font-bold">Reason for decision<input className="rounded-lg border p-2 font-normal" value={reasonFor(`booking:${booking.id}`)} onChange={(event) => setReasons((current) => ({ ...current, [`booking:${booking.id}`]: event.target.value }))} /></label>
        <div className="flex gap-2"><button type="button" className="btn btn-primary" disabled={Boolean(busy)} onClick={() => void moderateBooking(booking, "approve_booking")}>Approve and start</button><button type="button" className="btn btn-secondary" disabled={Boolean(busy)} onClick={() => void moderateBooking(booking, "reject_booking")}>Reject</button></div>
      </article>) : <p className="card p-4 text-[var(--text-2)]">No bookings are waiting for review.</p>}
      {settings.bookings.filter((booking) => booking.status !== "pending_review").map((booking) => <p key={booking.id} className="text-sm text-[var(--text-2)]">{vendorName(booking)} · {TYPE_LABELS[booking.type] ?? booking.type} · {bookingStatus(booking.status)}{booking.ends_at ? ` · ends ${new Date(booking.ends_at).toLocaleString()}` : ""}</p>)}
    </section>

    <section className="grid gap-4">
      <div><h2 className="text-xl font-black">Snapshot monitor</h2><p className="text-sm text-[var(--text-2)]">Most recent stored section snapshots by zone.</p></div>
      <div className="card grid gap-3 p-4">
        {Array.from(latestSnapshotBySection.values()).map((snapshot) => <div key={`${snapshot.section_id}:${snapshot.zone_id}`} className="flex flex-wrap justify-between gap-2 border-b border-[var(--line)] pb-2 last:border-0">
          <strong>{SECTION_LABELS[snapshot.section_id] ?? snapshot.section_id} · zone {snapshot.zone_id}</strong>
          <span className="text-sm text-[var(--text-2)]">{snapshot.card_ids.length} cards · captured {new Date(snapshot.captured_at).toLocaleString()}</span>
        </div>)}
        {latestSnapshotBySection.size === 0 && <p className="text-[var(--text-2)]">No section snapshots have been captured yet.</p>}
      </div>
    </section>
  </main>;
}
