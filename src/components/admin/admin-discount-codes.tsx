"use client";

import { useEffect, useMemo, useState } from "react";
import { zar } from "@/lib/money";
import { displayProductName } from "@/lib/product-display";

type Product = { id: string; name: string; menu_category: string | null; price_cents: number };
type Vendor = { id: string; business_name: string; status: string; products: Product[] };
type Target = { scope: "all" | "categories" | "items"; categories: string[]; productIds: string[] };
type CampaignPromotion = {
  id: string;
  name: string;
  vendor_id: string;
  type: "percent" | "amount";
  percent_off: number | null;
  amount_off_cents: number | null;
  starts_at: string;
  ends_at: string | null;
  is_active: boolean;
  discount_scope: Target["scope"];
  vendors: { business_name: string; slug: string } | { business_name: string; slug: string }[] | null;
};
type Campaign = { id: string; code: string; created_at: string; promotions: CampaignPromotion[] };

function localDate(value: string) {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function AdminDiscountCodes() {
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [selected, setSelected] = useState<Record<string, Target>>({});
  const [name, setName] = useState("");
  const [type, setType] = useState<"percent" | "amount">("percent");
  const [value, setValue] = useState("");
  const [code, setCode] = useState("");
  const [startsAt, setStartsAt] = useState(localDate(new Date().toISOString()));
  const [endsAt, setEndsAt] = useState("");
  const [createdCode, setCreatedCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function load() {
    const response = await fetch("/api/admin/discount-codes", { cache: "no-store" });
    const result = await response.json() as { vendors?: Vendor[]; campaigns?: Campaign[]; error?: string };
    if (!response.ok) throw new Error(result.error ?? "Could not load discount codes.");
    setVendors(result.vendors ?? []);
    setCampaigns(result.campaigns ?? []);
  }

  useEffect(() => { void load().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load discount codes.")); }, []);

  const selectedVendors = useMemo(() => vendors.filter((vendor) => selected[vendor.id]), [vendors, selected]);

  function setTarget(vendorId: string, update: Partial<Target>) {
    setSelected((current) => ({ ...current, [vendorId]: { ...current[vendorId], ...update } }));
  }

  async function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const numeric = Number(value.replace(",", "."));
      if (!Number.isFinite(numeric) || numeric <= 0) throw new Error("Enter a discount value greater than zero.");
      const response = await fetch("/api/admin/discount-codes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          type,
          value: type === "percent" ? Math.round(numeric) : Math.round(numeric * 100),
          ...(code.trim() ? { code: code.trim() } : {}),
          startsAt: new Date(startsAt).toISOString(),
          endsAt: endsAt ? new Date(endsAt).toISOString() : null,
          targets: selectedVendors.map((vendor) => ({ vendorId: vendor.id, ...selected[vendor.id] })),
        }),
      });
      const result = await response.json() as { code?: string; error?: string };
      if (!response.ok || !result.code) throw new Error(result.error ?? "Could not create discount code.");
      setCreatedCode(result.code);
      setMessage("Code created. Copy or share it with customers.");
      setName("");
      setValue("");
      setCode("");
      setSelected({});
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not create discount code.");
    } finally {
      setBusy(false);
    }
  }

  async function toggle(campaign: Campaign) {
    setBusy(true);
    setError("");
    try {
      const isActive = !campaign.promotions.some((promotion) => promotion.is_active);
      const response = await fetch("/api/admin/discount-codes", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ campaignId: campaign.id, isActive }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not update this discount code.");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update this discount code.");
    } finally {
      setBusy(false);
    }
  }

  async function copy(value: string) {
    try {
      if (!navigator.clipboard) throw new Error("Clipboard access is unavailable in this browser.");
      await navigator.clipboard.writeText(value);
      setMessage("Copied to clipboard.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not copy to clipboard.");
    }
  }

  async function shareCampaign(campaign: Campaign, name: string) {
    const shops = campaign.promotions.map((promotion) => {
      const relation = Array.isArray(promotion.vendors) ? promotion.vendors[0] : promotion.vendors;
      return relation ? `${relation.business_name}: ${new URL(`/v/${relation.slug}`, window.location.origin)}` : "";
    }).filter(Boolean);
    const text = `${name}: use discount code ${campaign.code} when ordering.\n${shops.join("\n")}`;
    try {
      if (navigator.share) await navigator.share({ title: name, text });
      else await copy(text);
    } catch (reason) {
      if (reason instanceof DOMException && reason.name === "AbortError") return;
      setError(reason instanceof Error ? reason.message : "Could not share this discount code.");
    }
  }

  return <section>
    {error && <p role="alert" className="mb-4 rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]">{error}</p>}
    {message && <p role="status" className="mb-4 rounded-xl bg-[var(--primary-50)] p-3 text-sm">{message}</p>}
    {createdCode && <aside className="card mb-5 flex flex-wrap items-center justify-between gap-4 p-4"><div><p className="text-sm font-bold">New discount code</p><code className="text-2xl font-black tracking-wider">{createdCode}</code></div><button className="btn btn-primary" type="button" onClick={() => void copy(createdCode)}>Copy code</button></aside>}
    <form className="card mb-6 grid gap-4 p-4" onSubmit={(event) => void create(event)}>
      <h2 className="text-lg font-black">Create a discount code</h2>
      <label className="text-sm font-bold">Campaign name<input className="field mt-1" required maxLength={80} value={name} onChange={(event) => setName(event.target.value)} /></label>
      <label className="text-sm font-bold">Custom code (optional)<input className="field mt-1 uppercase" maxLength={8} value={code} onChange={(event) => setCode(event.target.value.toUpperCase())} /><span className="mt-1 block text-xs font-normal text-[var(--text-2)]">Use 4 to 8 letters or numbers. Example: WELCOME, FIRST10, SAVE15.</span></label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-bold">Discount type<select className="field mt-1" value={type} onChange={(event) => setType(event.target.value as typeof type)}><option value="percent">Percent off</option><option value="amount">Rand off per item</option></select></label>
        <label className="text-sm font-bold">{type === "percent" ? "Percent off" : "Rand off each item"}<input className="field mt-1" type="number" min={type === "percent" ? 1 : "0.01"} max={type === "percent" ? 90 : 10_000} step={type === "percent" ? 1 : 0.01} required value={value} onChange={(event) => setValue(event.target.value)} /></label>
      </div>
      <p className="text-xs text-[var(--text-2)]">Discount codes do not stack with an automatic offer on the same item.</p>
      <fieldset className="grid gap-2 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-bold">Apply to shops (each selected shop defaults to its entire menu)</legend>
        {vendors.map((vendor) => <label key={vendor.id} className="flex items-center gap-3 rounded-xl bg-[var(--bg)] p-3 text-sm">
          <input type="checkbox" checked={Boolean(selected[vendor.id])} onChange={(event) => setSelected((current) => {
            if (!event.target.checked) { const next = { ...current }; delete next[vendor.id]; return next; }
            return { ...current, [vendor.id]: { scope: "all", categories: [], productIds: [] } };
          })} />
          <span>{vendor.business_name}</span>
        </label>)}
      </fieldset>
      {selectedVendors.map((vendor) => {
        const target = selected[vendor.id];
        const categories = [...new Set(vendor.products.map((product) => product.menu_category?.trim()).filter((category): category is string => Boolean(category)))].sort();
        return <fieldset key={vendor.id} className="grid gap-3 rounded-xl border border-[var(--line)] p-3">
          <legend className="px-1 text-sm font-black">{vendor.business_name} eligibility</legend>
          <div className="grid gap-2 sm:grid-cols-3">{(["all", "categories", "items"] as const).map((scope) => <button key={scope} type="button" className={`btn ${target.scope === scope ? "btn-primary" : "btn-secondary"}`} onClick={() => setTarget(vendor.id, { scope })}>{scope === "all" ? "Entire menu" : scope === "categories" ? "Categories" : "Selected items"}</button>)}</div>
          {target.scope === "categories" && <div className="grid gap-2 sm:grid-cols-2">{categories.map((category) => <label key={category} className="flex items-center justify-between rounded-xl bg-[var(--bg)] p-3 text-sm">{category}<input type="checkbox" checked={target.categories.includes(category)} onChange={(event) => setTarget(vendor.id, { categories: event.target.checked ? [...target.categories, category] : target.categories.filter((value) => value !== category) })} /></label>)}</div>}
          {target.scope === "items" && <div className="max-h-52 space-y-2 overflow-auto">{vendor.products.map((product) => <label key={product.id} className="flex items-center justify-between gap-3 rounded-xl bg-[var(--bg)] p-3 text-sm"><span>{displayProductName(product.name)} · {product.menu_category ?? "Other"} · {zar(product.price_cents)}</span><input type="checkbox" checked={target.productIds.includes(product.id)} onChange={(event) => setTarget(vendor.id, { productIds: event.target.checked ? [...target.productIds, product.id] : target.productIds.filter((id) => id !== product.id) })} /></label>)}</div>}
        </fieldset>;
      })}
      <div className="grid gap-3 sm:grid-cols-2"><label className="text-sm font-bold">Starts<input className="field mt-1" type="datetime-local" required value={startsAt} onChange={(event) => setStartsAt(event.target.value)} /></label><label className="text-sm font-bold">Ends (optional)<input className="field mt-1" type="datetime-local" value={endsAt} onChange={(event) => setEndsAt(event.target.value)} /></label></div>
      <button className="btn btn-primary w-full" disabled={busy || !selectedVendors.length || selectedVendors.some((vendor) => selected[vendor.id].scope === "categories" && !selected[vendor.id].categories.length || selected[vendor.id].scope === "items" && !selected[vendor.id].productIds.length)}>{busy ? "Saving…" : "Create discount code"}</button>
    </form>
    <h2 className="mb-3 text-xl font-black">Existing discount codes</h2>
    {campaigns.length ? <div className="grid gap-3">{campaigns.map((campaign) => {
      const first = campaign.promotions[0];
      const active = campaign.promotions.some((promotion) => promotion.is_active);
      const offer = first?.type === "percent" ? `${first.percent_off}% off` : `${zar(first?.amount_off_cents ?? 0)} off per item`;
      const shopNames = campaign.promotions.map((promotion) => {
        const relation = Array.isArray(promotion.vendors) ? promotion.vendors[0] : promotion.vendors;
        return relation?.business_name ?? "Shop";
      });
      return <article className="card flex flex-wrap items-start justify-between gap-4 p-4" key={campaign.id}>
        <div><code className="text-lg font-black tracking-wider">{campaign.code}</code><h3 className="font-bold">{first?.name ?? "Discount code"}</h3><p className="text-sm text-[var(--text-2)]">{offer} · {active ? "Active" : "Paused"}</p><p className="mt-1 text-xs text-[var(--muted)]">{shopNames.join(", ")}</p><p className="mt-1 text-xs text-[var(--muted)]">{first ? new Date(first.starts_at).toLocaleDateString() : ""} – {first?.ends_at ? new Date(first.ends_at).toLocaleDateString() : "No end date"}</p></div>
        <div className="flex gap-2"><button className="btn btn-secondary" type="button" onClick={() => void copy(campaign.code)}>Copy</button><button className="btn btn-secondary" type="button" onClick={() => void shareCampaign(campaign, first?.name ?? "Shop discount")}>Share</button><button className="btn btn-primary" type="button" disabled={busy} onClick={() => void toggle(campaign)}>{active ? "Pause all shops" : "Resume all shops"}</button></div>
      </article>;
    })}</div> : <p className="card p-4 text-sm text-[var(--text-2)]">No discount codes yet.</p>}
  </section>;
}
