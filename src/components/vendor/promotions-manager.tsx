"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { zar } from "@/lib/money";
import { cachedFetch, clearClientReadCache } from "@/lib/client-read-cache";

type MenuItem = { id: string; name: string; price_cents: number };
type Promotion = {
  id: string; name: string; type: "percent" | "amount" | "bundle";
  percent_off: number | null; amount_off_cents: number | null; bundle_price_cents: number | null;
  starts_at: string; ends_at: string | null; is_active: boolean; status: string;
  performance: { uses: number; discount_given_cents: number };
  promotion_items: { product_id: string; quantity: number; products: { name: string; price_cents: number } }[];
};

function localDate(value: string) {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function PromotionsManager() {
  const [items, setItems] = useState<MenuItem[]>([]);
  const [promotions, setPromotions] = useState<Promotion[]>([]);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [type, setType] = useState<"percent" | "amount" | "bundle">("percent");
  const [value, setValue] = useState("");
  const [selected, setSelected] = useState<Record<string, number>>({});
  const [startsAt, setStartsAt] = useState(localDate(new Date().toISOString()));
  const [endsAt, setEndsAt] = useState("");
  const [busy, setBusy] = useState(false);
  const [updatingPromotionId, setUpdatingPromotionId] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function load() {
    const [itemResponse, promotionResponse] = await Promise.all([cachedFetch("/api/vendor/menu"), cachedFetch("/api/vendor/promotions")]);
    const itemBody = await itemResponse.json() as { products?: MenuItem[]; error?: string };
    const promotionBody = await promotionResponse.json() as { promotions?: Promotion[]; error?: string };
    if (!itemResponse.ok || !promotionResponse.ok) throw new Error(itemBody.error ?? promotionBody.error ?? "Could not load promotions.");
    setItems(itemBody.products ?? []);
    setPromotions(promotionBody.promotions ?? []);
  }

  useEffect(() => { void load().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load promotions.")); }, []);

  async function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const selectedItems = Object.entries(selected).filter(([, quantity]) => quantity > 0).map(([productId, quantity]) => ({ productId, quantity }));
      const numeric = Number(value.replace(",", "."));
      if (!Number.isFinite(numeric) || numeric <= 0) throw new Error("Enter a value greater than zero.");
      const cents = Math.round(numeric * 100);
      const response = await fetch("/api/vendor/promotions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name, type,
          ...(type === "percent" ? { percentOff: Math.round(numeric) } : {}),
          ...(type === "amount" ? { amountOffCents: cents } : {}),
          ...(type === "bundle" ? { bundlePriceCents: cents } : {}),
          startsAt: new Date(startsAt).toISOString(),
          endsAt: endsAt ? new Date(endsAt).toISOString() : null,
          items: selectedItems,
        }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not create promotion.");
      clearClientReadCache();
      setName("");
      setValue("");
      setSelected({});
      setOpen(false);
      setMessage("Promotion saved.");
      await load();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not create promotion."); }
    finally { setBusy(false); }
  }

  async function toggle(promotion: Promotion) {
    if (busy || updatingPromotionId) return;
    setUpdatingPromotionId(promotion.id);
    setError("");
    try {
      const response = await fetch(`/api/vendor/promotions/${promotion.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !promotion.is_active }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not update promotion.");
      clearClientReadCache();
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update promotion.");
    } finally {
      setUpdatingPromotionId("");
    }
  }

  function offer(promotion: Promotion) {
    if (promotion.type === "percent") return `${promotion.percent_off}% off`;
    if (promotion.type === "amount") return `${zar(promotion.amount_off_cents ?? 0)} off per item`;
    return `Bundle for ${zar(promotion.bundle_price_cents ?? 0)}`;
  }

  return <main className="vendor-page vendor-promotions-page mx-auto max-w-3xl px-4 py-6 pb-32">
    <Link href="/vendor" className="font-bold text-[var(--primary-700)]">{"<"} Vendor home</Link>
    <p className="vendor-page-kicker">Bring customers back</p>
    <div className="my-5 flex items-center justify-between gap-3"><h1 className="text-3xl font-black">Promotions</h1><button className="btn btn-primary" onClick={() => setOpen((value) => !value)}>+ New</button></div>
    {error && <p className="mb-4 rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]" role="alert">{error}</p>}
    {message && <p className="mb-4 rounded-xl bg-[var(--success-bg)] p-3 text-sm text-[var(--success)]" role="status">{message}</p>}
    {open && <form className="vendor-promotion-form card mb-5 space-y-4 p-4" onSubmit={(event) => void create(event)}>
      <h2 className="text-lg font-bold">Create promotion</h2>
      <label className="block text-sm font-semibold">Name<input className="field mt-1" required maxLength={80} value={name} onChange={(event) => setName(event.target.value)} /></label>
      <fieldset><legend className="mb-2 text-sm font-semibold">Promotion type</legend><div className="grid grid-cols-3 gap-2">{(["percent", "amount", "bundle"] as const).map((choice) => <button key={choice} type="button" className={`btn ${type === choice ? "btn-primary" : "btn-secondary"}`} onClick={() => setType(choice)}>{choice === "percent" ? "% Off" : choice === "amount" ? "R Off" : "Bundle"}</button>)}</div></fieldset>
      <label className="block text-sm font-semibold">{type === "percent" ? "Percent off" : type === "amount" ? "Rand off each item" : "Bundle price in Rand"}<input className="field mt-1" type="number" step={type === "percent" ? "1" : "0.01"} min="0.01" max={type === "percent" ? "90" : undefined} required value={value} onChange={(event) => setValue(event.target.value)} /></label>
      <fieldset><legend className="mb-2 text-sm font-semibold">Choose menu items</legend><div className="max-h-56 space-y-2 overflow-auto">{items.map((item) => <label key={item.id} className="flex items-center justify-between gap-3 rounded-xl bg-[var(--bg)] p-3 text-sm"><span>{item.name} · {zar(item.price_cents)}</span><input aria-label={`Include ${item.name}`} type="checkbox" checked={(selected[item.id] ?? 0) > 0} onChange={(event) => setSelected((current) => ({ ...current, [item.id]: event.target.checked ? 1 : 0 }))} /></label>)}</div></fieldset>
      {type === "bundle" && Object.entries(selected).filter(([, quantity]) => quantity > 0).map(([id, quantity]) => {
        const item = items.find((row) => row.id === id);
        return <label key={id} className="block text-sm">{item?.name} quantity<input className="field mt-1" type="number" min={1} max={50} value={quantity} onChange={(event) => setSelected((current) => ({ ...current, [id]: Math.max(1, Number(event.target.value)) }))} /></label>;
      })}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><label className="block text-sm font-semibold">Starts<input className="field mt-1" type="datetime-local" required value={startsAt} onChange={(event) => setStartsAt(event.target.value)} /></label><label className="block text-sm font-semibold">Ends (optional)<input className="field mt-1" type="datetime-local" value={endsAt} onChange={(event) => setEndsAt(event.target.value)} /></label></div>
      <button className="btn btn-primary w-full" aria-busy={busy} disabled={busy || Boolean(updatingPromotionId)}>{busy ? "Saving..." : "Save promotion"}</button>
    </form>}
    {promotions.length ? <div className="vendor-promotion-list space-y-3">{promotions.map((promotion) => <article key={promotion.id} className="vendor-promotion-card card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-bold">{promotion.name}</h2><p className="mt-1 text-sm text-[var(--text-2)]">{offer(promotion)} · {promotion.status}</p><p className="mt-1 text-xs text-[var(--muted)]">{new Date(promotion.starts_at).toLocaleDateString()} – {promotion.ends_at ? new Date(promotion.ends_at).toLocaleDateString() : "No end date"}</p></div><button className="btn btn-secondary" type="button" aria-busy={updatingPromotionId === promotion.id} disabled={busy || Boolean(updatingPromotionId)} onClick={() => void toggle(promotion)}>{updatingPromotionId === promotion.id ? "Updating…" : promotion.is_active ? "Pause" : "Resume"}</button></div>
      <p className="mt-3 text-sm">{promotion.performance.uses} uses · {zar(promotion.performance.discount_given_cents)} discount in last 30 days</p>
      <p className="mt-2 text-xs text-[var(--muted)]">{promotion.promotion_items.map((row) => `${row.quantity}× ${row.products.name}`).join(" · ")}</p>
    </article>)}</div> : <p className="card p-5 text-sm text-[var(--text-2)]">No promotions yet. Create one to offer your customers a discount.</p>}
  </main>;
}
