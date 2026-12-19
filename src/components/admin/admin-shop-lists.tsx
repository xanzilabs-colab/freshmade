"use client";

import { useEffect, useState } from "react";
import { zar } from "@/lib/money";

type Product = { id: string; name: string };
type Partner = { id: string; vendor_id: string; display_name: string; is_enabled: boolean; agreement_signed_at: string | null; shop_catalogue_partner_products: { id: string; catalogue_product_id: string; price_cents: number; is_available: boolean }[] };
type Vendor = { id: string; business_name: string };
type Submission = {
  id: string;
  customer_name: string;
  kind: "shopping" | "stokvel" | "errands";
  name: string;
  status: string;
  payment_status: string;
  payment_option: string | null;
  total_cents: number;
  delivery_address_text: string | null;
  submitted_at: string | null;
  shop_list_items: { id: string; name: string; quantity: number }[];
  shop_runs: { id: string; status: string; driver_id: string | null } | null;
};
type State = { products: Product[]; partners: Partner[]; vendors: Vendor[]; submissions: Submission[]; settings: { cashEnabled: boolean; fixedHoldCents: number; deliveryFeeCents: number } };

export function AdminShopLists() {
  const [data, setData] = useState<State | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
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
      <h2 className="text-xl font-bold">Submitted errands and shopping requests</h2>
      <p className="text-sm text-[var(--text-2)]">Requests waiting for payment are visible here but are not sent to drivers until payment clears. Cash-on-delivery requests can be claimed by an approved shopper.</p>
      {data?.submissions.length
        ? <div className="grid gap-3">
          {data.submissions.map((submission) => <article key={submission.id} className="rounded-xl border border-slate-200 p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="font-bold">{submission.name}</h3>
                <p className="text-sm text-[var(--text-2)]">{submission.kind === "errands" ? "Errands" : submission.kind === "stokvel" ? "Stokvel" : "Shopping"} · {submission.customer_name} · {submission.submitted_at ? new Date(submission.submitted_at).toLocaleString("en-ZA") : "Submission time unavailable"}</p>
              </div>
              <strong>{zar(submission.total_cents)}</strong>
            </div>
            <p className="mt-2 text-sm">List: {submission.shop_list_items.map((item) => `${item.quantity} × ${item.name}`).join(", ") || "No items"}</p>
            {submission.delivery_address_text && <p className="mt-1 text-sm text-[var(--text-2)]">Deliver to {submission.delivery_address_text}</p>}
            <p className="mt-2 text-sm">Request: <b>{submission.status.replaceAll("_", " ")}</b> · Payment: <b>{submission.payment_status.replaceAll("_", " ")}</b> ({submission.payment_option?.replaceAll("_", " ") ?? "not selected"}) · Driver run: <b>{submission.shop_runs?.status.replaceAll("_", " ") ?? "not dispatched"}</b></p>
          </article>)}
        </div>
        : <p className="text-sm text-[var(--text-2)]">No submitted requests are waiting or in progress.</p>}
    </section>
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
