"use client";

import { useEffect, useState } from "react";

type Product = { id: string; name: string; brand: string | null; size_label: string | null; barcode: string | null; price_cents: number; image_path: string | null; category: string | null; is_active: boolean };
type Partner = { id: string; vendor_id: string; display_name: string; is_enabled: boolean; agreement_signed_at: string | null; shop_catalogue_partner_products: { id: string; catalogue_product_id: string; price_cents: number; is_available: boolean }[] };
type Vendor = { id: string; business_name: string };
type State = { products: Product[]; partners: Partner[]; vendors: Vendor[]; settings: { cashEnabled: boolean; fixedHoldCents: number; deliveryFeeCents: number } };

export function AdminShopLists() {
  const [data, setData] = useState<State | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [product, setProduct] = useState({ id: "", name: "", brand: "", sizeLabel: "", barcode: "", price: "", imagePath: "", category: "" });
  const [partner, setPartner] = useState({ vendorId: "", displayName: "", agreementSigned: false, enabled: false });
  const [mapping, setMapping] = useState({ partnerId: "", catalogueProductId: "", price: "", barcode: "" });
  const [settings, setSettings] = useState({ cashEnabled: false, fixedHold: "0", deliveryFee: "12.00" });

  async function load() {
    const response = await fetch("/api/admin/shop-lists", { cache: "no-store" });
    const result = await response.json() as State & { error?: string };
    if (!response.ok) throw new Error(result.error ?? "Could not load Shop List settings.");
    setData(result);
    setSettings({
      cashEnabled: result.settings.cashEnabled,
      fixedHold: (result.settings.fixedHoldCents / 100).toFixed(2),
      deliveryFee: (result.settings.deliveryFeeCents / 100).toFixed(2),
    });
  }

  useEffect(() => {
    void load().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load Shop List settings."));
  }, []);

  async function submit(path: string, method: "POST" | "PATCH", body: unknown) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not save Shop List settings.");
      await load();
      setMessage("Shop List settings saved.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save Shop List settings.");
    } finally {
      setBusy(false);
    }
  }

  const cents = (value: string) => Math.round(Number(value.replace(",", ".")) * 100);
  return <main className="admin-main">
    <div className="admin-page-heading"><p className="admin-eyebrow">Shop Lists</p><h1 className="text-3xl font-black">Catalogue and Shop Run settings</h1><p className="mt-1 text-[var(--text-2)]">Manage catalogue pricing, partner pickup, holding amounts and payment options.</p></div>
    {error && <p className="card mt-4 p-4 text-red-700" role="alert">{error}</p>}
    {message && <p className="card mt-4 p-4 text-green-700" role="status">{message}</p>}
    <section className="card mt-6 grid gap-3 p-5">
      <h2 className="text-xl font-bold">Shop List settings</h2>
      <label className="flex items-center gap-2"><input type="checkbox" checked={settings.cashEnabled} onChange={(event) => setSettings({ ...settings, cashEnabled: event.target.checked })} /> Enable cash on delivery</label>
      <label className="admin-shoplist-field">Fixed holding amount (rand)<input inputMode="decimal" value={settings.fixedHold} onChange={(event) => setSettings({ ...settings, fixedHold: event.target.value })} /></label>
      <label className="admin-shoplist-field">Delivery fee (rand)<input inputMode="decimal" value={settings.deliveryFee} onChange={(event) => setSettings({ ...settings, deliveryFee: event.target.value })} /></label>
      <button className="btn btn-primary w-fit" disabled={busy} onClick={() => void submit("/api/admin/shop-lists", "PATCH", {
        cashEnabled: settings.cashEnabled, fixedHoldCents: cents(settings.fixedHold), deliveryFeeCents: cents(settings.deliveryFee),
      })}>Save settings</button>
    </section>
    <section className="card mt-4 grid gap-3 p-5">
      <h2 className="text-xl font-bold">Add catalogue product</h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <input placeholder="Product name" value={product.name} onChange={(event) => setProduct({ ...product, name: event.target.value })} />
        <input placeholder="Brand" value={product.brand} onChange={(event) => setProduct({ ...product, brand: event.target.value })} />
        <input placeholder="Size (e.g. 2 L)" value={product.sizeLabel} onChange={(event) => setProduct({ ...product, sizeLabel: event.target.value })} />
        <input placeholder="Barcode" value={product.barcode} onChange={(event) => setProduct({ ...product, barcode: event.target.value })} />
        <input placeholder="Price (rand)" inputMode="decimal" value={product.price} onChange={(event) => setProduct({ ...product, price: event.target.value })} />
        <input placeholder="Category" value={product.category} onChange={(event) => setProduct({ ...product, category: event.target.value })} />
        <input className="sm:col-span-2" placeholder="Catalogue image path (optional)" value={product.imagePath} onChange={(event) => setProduct({ ...product, imagePath: event.target.value })} />
      </div>
      <button className="btn btn-primary w-fit" disabled={busy || !product.name || !product.price} onClick={() => void submit("/api/admin/shop-lists", "POST", {
        id: product.id || undefined, name: product.name, brand: product.brand || null, sizeLabel: product.sizeLabel || null, barcode: product.barcode || null,
        priceCents: cents(product.price), imagePath: product.imagePath || null, category: product.category || null,
      })}>{product.id ? "Save product" : "Add product"}</button>
      <div className="grid gap-2">{(data?.products ?? []).map((item) => <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 py-2 text-sm" key={item.id}>
        <span>{item.name} {item.brand ?? ""} · {(item.price_cents / 100).toFixed(2)} {item.is_active ? "" : "· inactive"}</span>
        <span className="flex gap-2">
          <button type="button" className="btn btn-secondary" onClick={() => setProduct({
            id: item.id, name: item.name, brand: item.brand ?? "", sizeLabel: item.size_label ?? "", barcode: item.barcode ?? "",
            price: (item.price_cents / 100).toFixed(2), imagePath: item.image_path ?? "", category: item.category ?? "",
          })}>Edit</button>
          {item.is_active && <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void submit("/api/admin/shop-lists", "POST", {
            id: item.id, name: item.name, brand: item.brand, sizeLabel: item.size_label, barcode: item.barcode,
            priceCents: item.price_cents, imagePath: item.image_path, category: item.category, isActive: false,
          })}>Deactivate</button>}
        </span>
      </div>)}</div>
    </section>
    <section className="card mt-4 grid gap-3 p-5">
      <h2 className="text-xl font-bold">Partner pickup</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <select value={partner.vendorId} onChange={(event) => setPartner({ ...partner, vendorId: event.target.value, displayName: data?.vendors.find((vendor) => vendor.id === event.target.value)?.business_name ?? "" })}>
          <option value="">Select vendor</option>{(data?.vendors ?? []).map((vendor) => <option value={vendor.id} key={vendor.id}>{vendor.business_name}</option>)}
        </select>
        <input placeholder="Partner display name" value={partner.displayName} onChange={(event) => setPartner({ ...partner, displayName: event.target.value })} />
      </div>
      <label className="flex items-center gap-2"><input type="checkbox" checked={partner.agreementSigned} onChange={(event) => setPartner({ ...partner, agreementSigned: event.target.checked })} /> Signed agreement confirmed</label>
      <label className="flex items-center gap-2"><input type="checkbox" checked={partner.enabled} onChange={(event) => setPartner({ ...partner, enabled: event.target.checked })} /> Enable partner pickup</label>
      <button className="btn btn-primary w-fit" disabled={busy || !partner.vendorId || !partner.displayName} onClick={() => void submit("/api/admin/shop-lists/partners", "POST", {
        vendorId: partner.vendorId, displayName: partner.displayName, agreementSigned: partner.agreementSigned, enabled: partner.enabled,
      })}>Save partner</button>
      {(data?.partners ?? []).map((item) => <div key={item.id} className="border-b border-slate-200 py-2 text-sm">
        <strong>{item.display_name}</strong> · {item.is_enabled ? "Enabled" : "Disabled"} · {item.shop_catalogue_partner_products.length} partner products
      </div>)}
      {data?.partners[0] && data.products[0] && <div className="grid gap-2 border-t border-slate-200 pt-3 sm:grid-cols-3">
        <select value={mapping.partnerId} onChange={(event) => setMapping({ ...mapping, partnerId: event.target.value })}><option value="">Partner</option>{data.partners.map((item) => <option key={item.id} value={item.id}>{item.display_name}</option>)}</select>
        <select value={mapping.catalogueProductId} onChange={(event) => setMapping({ ...mapping, catalogueProductId: event.target.value })}><option value="">Catalogue item</option>{data.products.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
        <input placeholder="Partner price (rand)" inputMode="decimal" value={mapping.price} onChange={(event) => setMapping({ ...mapping, price: event.target.value })} />
        <input placeholder="Partner barcode" value={mapping.barcode} onChange={(event) => setMapping({ ...mapping, barcode: event.target.value })} />
        <button className="btn btn-primary w-fit" disabled={busy || !mapping.partnerId || !mapping.catalogueProductId || !mapping.price} onClick={() => void submit("/api/admin/shop-lists/partners/products", "POST", {
          partnerId: mapping.partnerId, catalogueProductId: mapping.catalogueProductId, priceCents: cents(mapping.price), barcode: mapping.barcode || null,
        })}>Save partner catalogue item</button>
      </div>}
    </section>
  </main>;
}
