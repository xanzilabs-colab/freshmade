"use client";

import { useEffect, useState } from "react";
import { zar } from "@/lib/money";
import { displayProductName } from "@/lib/product-display";
import { cachedFetch, clearClientReadCache } from "@/lib/client-read-cache";

type MenuItem = { id: string; name: string; menu_category: string | null; price_cents: number };
type Promotion = {
  id: string; name: string; type: "percent" | "amount" | "bundle";
  percent_off: number | null; amount_off_cents: number | null; bundle_price_cents: number | null;
  discount_code: string | null; discount_scope: "all" | "categories" | "items";
  starts_at: string; ends_at: string | null; is_active: boolean; status: string;
  performance: { uses: number; discount_given_cents: number };
  promotion_items: { product_id: string; quantity: number; products: { name: string; price_cents: number } }[];
  promotion_categories: { menu_category: string }[];
};

function localDate(value: string) {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function PromotionsManager() {
  const [items, setItems] = useState<MenuItem[]>([]);
  const [promotions, setPromotions] = useState<Promotion[]>([]);
  const [vendorSlug, setVendorSlug] = useState("");
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [type, setType] = useState<"percent" | "amount" | "bundle">("percent");
  const [discountCodeMode, setDiscountCodeMode] = useState(false);
  const [discountCode, setDiscountCode] = useState("");
  const [scope, setScope] = useState<"all" | "categories" | "items">("all");
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [value, setValue] = useState("");
  const [selected, setSelected] = useState<Record<string, number>>({});
  const [startsAt, setStartsAt] = useState(localDate(new Date().toISOString()));
  const [endsAt, setEndsAt] = useState("");
  const [busy, setBusy] = useState(false);
  const [updatingPromotionId, setUpdatingPromotionId] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [createdCode, setCreatedCode] = useState("");
  const [createdCodeName, setCreatedCodeName] = useState("");
  const categories = [...new Set(items.map((item) => item.menu_category?.trim()).filter((category): category is string => Boolean(category)))].sort();

  async function load() {
    const [itemResponse, promotionResponse] = await Promise.all([cachedFetch("/api/vendor/menu"), cachedFetch("/api/vendor/promotions")]);
    const itemBody = await itemResponse.json() as { products?: MenuItem[]; error?: string };
    const promotionBody = await promotionResponse.json() as { promotions?: Promotion[]; vendorSlug?: string; error?: string };
    if (!itemResponse.ok || !promotionResponse.ok) throw new Error(itemBody.error ?? promotionBody.error ?? "Could not load promotions.");
    setItems(itemBody.products ?? []);
    setPromotions(promotionBody.promotions ?? []);
    setVendorSlug(promotionBody.vendorSlug ?? "");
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
          name, type: discountCodeMode && type === "bundle" ? "percent" : type,
          isDiscountCode: discountCodeMode,
          ...(discountCodeMode && discountCode.trim() ? { discountCode: discountCode.trim() } : {}),
          ...(discountCodeMode ? { scope, categories: scope === "categories" ? selectedCategories : [] } : {}),
          ...(type === "percent" ? { percentOff: Math.round(numeric) } : {}),
          ...(type === "amount" ? { amountOffCents: cents } : {}),
          ...(type === "bundle" && !discountCodeMode ? { bundlePriceCents: cents } : {}),
          startsAt: new Date(startsAt).toISOString(),
          endsAt: endsAt ? new Date(endsAt).toISOString() : null,
          items: discountCodeMode
            ? scope === "items" ? selectedItems : []
            : selectedItems,
        }),
      });
      const result = await response.json() as { error?: string; code?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not create promotion.");
      clearClientReadCache();
      setName("");
      setDiscountCode("");
      setValue("");
      setSelected({});
      setSelectedCategories([]);
      setScope("all");
      setCreatedCode(result.code ?? "");
      setCreatedCodeName(name);
      setOpen(false);
      setMessage(result.code ? "Discount code created. Copy or share it with your customers." : "Promotion saved.");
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

  async function shareCode(code: string, promotionName: string) {
    const url = vendorSlug ? new URL(`/v/${vendorSlug}`, window.location.origin).toString() : window.location.origin;
    const text = `${promotionName}: use discount code ${code} when ordering. ${url}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: promotionName, text, url });
      } else {
        await navigator.clipboard.writeText(text);
        setMessage("Discount code and shop link copied.");
      }
    } catch (reason) {
      if (reason instanceof DOMException && reason.name === "AbortError") return;
      setError(reason instanceof Error ? reason.message : "Could not share the discount code.");
    }
  }

  async function copyCode(code: string) {
    try {
      if (!navigator.clipboard) throw new Error("Clipboard access is unavailable in this browser.");
      await navigator.clipboard.writeText(code);
      setMessage("Discount code copied.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not copy the discount code.");
    }
  }

  return <section className="vendor-promotions-page">
    <div className="vendor-promotions-heading"><div><p className="vendor-page-kicker">Bring customers back</p><h2>Promotions &amp; discount codes</h2><p>Create offers for your existing menu.</p></div><button className="vendor-create-button" type="button" onClick={() => setOpen((value) => !value)}><span aria-hidden>{open ? "×" : "+"}</span>{open ? "Close editor" : "Create promotion"}</button></div>
    {error && <p className="mb-4 rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]" role="alert">{error}</p>}
    {message && <p className="mb-4 rounded-xl bg-[var(--success-bg)] p-3 text-sm text-[var(--success)]" role="status">{message}</p>}
    {createdCode && <aside className="card mb-5 grid gap-3 p-4 sm:grid-cols-[1fr_auto] sm:items-center"><div><p className="text-sm font-bold">Your new discount code</p><code className="mt-1 block text-2xl font-black tracking-wider">{createdCode}</code></div><div className="flex flex-wrap gap-2"><button className="btn btn-secondary" type="button" onClick={() => void copyCode(createdCode)}>Copy code</button><button className="btn btn-primary" type="button" onClick={() => void shareCode(createdCode, createdCodeName || "Shop discount")}>Share</button><button className="btn btn-secondary" type="button" onClick={() => setCreatedCode("")}>Dismiss</button></div></aside>}
    {open && <form className="vendor-promotion-form card mb-5 space-y-4 p-4" onSubmit={(event) => void create(event)}>
      <h2 className="text-lg font-bold">Create promotion or discount code</h2>
      <label className="block text-sm font-semibold">Name<input className="field mt-1" required maxLength={80} value={name} onChange={(event) => setName(event.target.value)} /></label>
      {discountCodeMode && <label className="block text-sm font-semibold">Custom code (optional)<input className="field mt-1 uppercase" maxLength={8} value={discountCode} onChange={(event) => setDiscountCode(event.target.value.toUpperCase())} /><span className="mt-1 block text-xs font-normal text-[var(--muted)]">Use 4 to 8 letters or numbers. Example: WELCOME, FIRST10, SAVE15.</span></label>}
      <fieldset><legend className="mb-2 text-sm font-semibold">Offer type</legend><div className="grid grid-cols-2 gap-2"><button type="button" className={`btn ${discountCodeMode ? "btn-secondary" : "btn-primary"}`} onClick={() => setDiscountCodeMode(false)}>Automatic promotion</button><button type="button" className={`btn ${discountCodeMode ? "btn-primary" : "btn-secondary"}`} onClick={() => { setDiscountCodeMode(true); if (type === "bundle") setType("percent"); }}>Discount code</button></div></fieldset>
      <fieldset><legend className="mb-2 text-sm font-semibold">{discountCodeMode ? "Discount" : "Promotion type"}</legend><div className={`grid gap-2 ${discountCodeMode ? "grid-cols-2" : "grid-cols-3"}`}>{(discountCodeMode ? ["percent", "amount"] as const : ["percent", "amount", "bundle"] as const).map((choice) => <button key={choice} type="button" className={`btn ${type === choice ? "btn-primary" : "btn-secondary"}`} onClick={() => setType(choice)}>{choice === "percent" ? "% Off" : choice === "amount" ? "R Off" : "Bundle"}</button>)}</div></fieldset>
      <label className="block text-sm font-semibold">{type === "percent" ? "Percent off" : type === "amount" ? "Rand off per item" : "Bundle price in Rand"}<input className="field mt-1" type="number" step={type === "percent" ? "1" : "0.01"} min={type === "percent" ? "1" : "0.01"} max={type === "percent" ? "90" : 10_000} required value={value} onChange={(event) => setValue(event.target.value)} /></label>
      {discountCodeMode && <p className="text-xs text-[var(--muted)]">Discount codes do not stack with an automatic offer on the same item.</p>}
      {discountCodeMode ? <fieldset><legend className="mb-2 text-sm font-semibold">Items covered</legend><div className="grid gap-2 sm:grid-cols-3">{(["all", "categories", "items"] as const).map((value) => <button key={value} type="button" className={`btn ${scope === value ? "btn-primary" : "btn-secondary"}`} onClick={() => setScope(value)}>{value === "all" ? "Entire menu" : value === "categories" ? "Categories" : "Selected items"}</button>)}</div>
        {scope === "categories" && <div className="mt-3 grid gap-2 sm:grid-cols-2">{categories.map((category) => <label key={category} className="flex items-center justify-between gap-3 rounded-xl bg-[var(--bg)] p-3 text-sm"><span>{category}</span><input type="checkbox" checked={selectedCategories.includes(category)} onChange={(event) => setSelectedCategories((current) => event.target.checked ? [...current, category] : current.filter((value) => value !== category))} /></label>)}</div>}
        {scope === "items" && <div className="mt-3 max-h-56 space-y-2 overflow-auto">{items.map((item) => <label key={item.id} className="flex items-center justify-between gap-3 rounded-xl bg-[var(--bg)] p-3 text-sm"><span>{displayProductName(item.name)} · {zar(item.price_cents)}</span><input aria-label={`Include ${displayProductName(item.name)}`} type="checkbox" checked={(selected[item.id] ?? 0) > 0} onChange={(event) => setSelected((current) => ({ ...current, [item.id]: event.target.checked ? 1 : 0 }))} /></label>)}</div>}
      </fieldset> : <fieldset><legend className="mb-2 text-sm font-semibold">Choose menu items</legend><div className="max-h-56 space-y-2 overflow-auto">{items.map((item) => <label key={item.id} className="flex items-center justify-between gap-3 rounded-xl bg-[var(--bg)] p-3 text-sm"><span>{displayProductName(item.name)} · {zar(item.price_cents)}</span><input aria-label={`Include ${displayProductName(item.name)}`} type="checkbox" checked={(selected[item.id] ?? 0) > 0} onChange={(event) => setSelected((current) => ({ ...current, [item.id]: event.target.checked ? 1 : 0 }))} /></label>)}</div></fieldset>}
      {type === "bundle" && !discountCodeMode && Object.entries(selected).filter(([, quantity]) => quantity > 0).map(([id, quantity]) => {
        const item = items.find((row) => row.id === id);
        return <label key={id} className="block text-sm">{item ? displayProductName(item.name) : ""} quantity<input className="field mt-1" type="number" min={1} max={50} value={quantity} onChange={(event) => setSelected((current) => ({ ...current, [id]: Math.max(1, Number(event.target.value)) }))} /></label>;
      })}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><label className="block text-sm font-semibold">Starts<input className="field mt-1" type="datetime-local" required value={startsAt} onChange={(event) => setStartsAt(event.target.value)} /></label><label className="block text-sm font-semibold">Ends (optional)<input className="field mt-1" type="datetime-local" value={endsAt} onChange={(event) => setEndsAt(event.target.value)} /></label></div>
      <button className="btn btn-primary w-full" aria-busy={busy} disabled={busy || Boolean(updatingPromotionId) || (discountCodeMode && scope === "categories" && !selectedCategories.length) || (discountCodeMode && scope === "items" && !Object.values(selected).some((quantity) => quantity > 0))}>{busy ? "Saving..." : discountCodeMode ? "Create discount code" : "Save promotion"}</button>
    </form>}
    {promotions.length ? <div className="vendor-promotion-list space-y-3">{promotions.map((promotion) => <article key={promotion.id} className="vendor-promotion-card card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-bold">{promotion.name}</h2><p className="mt-1 text-sm text-[var(--text-2)]">{offer(promotion)} · {promotion.status}</p><p className="mt-1 text-xs text-[var(--muted)]">{new Date(promotion.starts_at).toLocaleDateString()} – {promotion.ends_at ? new Date(promotion.ends_at).toLocaleDateString() : "No end date"}</p></div><button className="btn btn-secondary" type="button" aria-busy={updatingPromotionId === promotion.id} disabled={busy || Boolean(updatingPromotionId)} onClick={() => void toggle(promotion)}>{updatingPromotionId === promotion.id ? "Updating…" : promotion.is_active ? "Pause" : "Resume"}</button></div>
      {promotion.discount_code && <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[var(--bg)] p-3"><div><p className="text-xs font-bold uppercase tracking-wide text-[var(--muted)]">Discount code</p><code className="text-lg font-black tracking-wider">{promotion.discount_code}</code></div><div className="flex gap-2"><button className="btn btn-secondary" type="button" onClick={() => void copyCode(promotion.discount_code!)}>Copy</button><button className="btn btn-primary" type="button" onClick={() => void shareCode(promotion.discount_code!, promotion.name)}>Share</button></div></div>}
      <p className="mt-3 text-sm">{promotion.performance.uses} uses · {zar(promotion.performance.discount_given_cents)} discount in last 30 days</p>
      <p className="mt-2 text-xs text-[var(--muted)]">{promotion.discount_code ? promotion.discount_scope === "all" ? "Entire menu" : promotion.discount_scope === "categories" ? promotion.promotion_categories.map((row) => row.menu_category).join(" · ") : promotion.promotion_items.map((row) => displayProductName(row.products.name)).join(" · ") : promotion.promotion_items.map((row) => `${row.quantity}× ${displayProductName(row.products.name)}`).join(" · ")}</p>
    </article>)}</div> : <p className="card p-5 text-sm text-[var(--text-2)]">No promotions yet. Create one to offer your customers a discount.</p>}
  </section>;
}
