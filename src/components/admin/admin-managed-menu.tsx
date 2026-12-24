"use client";

import Image from "next/image";
import { useCallback, useEffect, useState } from "react";
import { zar } from "@/lib/money";
import { displayProductName } from "@/lib/product-display";
import { normalizePlatformMenuJson, type PlatformMenuImportRow } from "@/lib/platform-menu-import";
import { menuCategoryOptions } from "@/lib/menu-categories";
import { suggestCatalogueFields } from "@/lib/shop-catalogue-gemini";
import { Loader } from "@/components/ui/loader";

type Product = {
  id: string;
  name: string;
  description: string | null;
  menu_category: string | null;
  price_cents: number;
  is_available: boolean;
  imageUrl: string | null;
};
type Form = { name: string; description: string; menuCategory: string; price: string; imageUrl: string };
const emptyForm: Form = { name: "", description: "", menuCategory: "Other", price: "", imageUrl: "" };

export function AdminManagedMenu({ vendorId }: { vendorId: string }) {
  const [businessName, setBusinessName] = useState("");
  const [products, setProducts] = useState<Product[]>([]);
  const [form, setForm] = useState<Form>(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [imageUrlDirty, setImageUrlDirty] = useState(false);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [importRows, setImportRows] = useState<PlatformMenuImportRow[]>([]);
  const [importFileName, setImportFileName] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch(`/api/admin/vendors/${vendorId}/menu`, { cache: "no-store" });
      const body = await response.json() as { vendor?: { business_name: string }; products?: Product[]; error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not load this menu.");
      setBusinessName(body.vendor?.business_name ?? "");
      setProducts(body.products ?? []);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load this menu.");
    } finally {
      setLoading(false);
    }
  }, [vendorId]);

  useEffect(() => { void reload(); }, [reload]);

  function startNew() {
    setEditingId(null);
    setForm(emptyForm);
    setImageUrlDirty(false);
    setImageFile(null);
    setMessage("");
  }

  function edit(product: Product) {
    setEditingId(product.id);
    setForm({
      name: product.name,
      description: product.description ?? "",
      menuCategory: product.menu_category ?? "Other",
      price: (product.price_cents / 100).toFixed(2),
      imageUrl: product.imageUrl ?? "",
    });
    setImageUrlDirty(false);
    setImageFile(null);
    setMessage("");
  }

  async function saveItem(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    const price = Number(form.price);
    if (!Number.isFinite(price) || price <= 0) {
      setError("Enter a valid price greater than zero.");
      return;
    }
    setSaving(true);
    try {
      const imageUrl = imageUrlDirty || !editingId ? form.imageUrl.trim() || null : undefined;
      const response = await fetch(`/api/admin/vendors/${vendorId}/menu`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save",
          ...(editingId ? { productId: editingId } : {}),
          name: form.name,
          description: form.description,
          menuCategory: form.menuCategory || "Other",
          priceCents: Math.round(price * 100),
          ...(imageUrl !== undefined ? { imageUrl } : {}),
        }),
      });
      const body = await response.json() as { productId?: string; warning?: string; error?: string };
      if (!response.ok || !body.productId) throw new Error(body.error ?? "Could not save this menu item.");
      setEditingId(body.productId);
      let saveMessage = body.warning ?? "";
      if (imageFile) {
        const upload = new FormData();
        upload.set("file", imageFile);
        const imageResponse = await fetch(`/api/admin/vendors/${vendorId}/menu/${body.productId}/image`, { method: "POST", body: upload });
        const imageBody = await imageResponse.json() as { warning?: string; error?: string };
        if (!imageResponse.ok) throw new Error(imageBody.error ?? "The item was saved, but its image could not be uploaded.");
        if (imageBody.warning) saveMessage = imageBody.warning;
      }
      startNew();
      setMessage(saveMessage || (editingId ? "Menu item updated." : "Menu item added."));
      await reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save this menu item.");
    } finally {
      setSaving(false);
    }
  }

  async function removeItem(product: Product) {
    if (!window.confirm(`Remove "${displayProductName(product.name)}" from this menu?`)) return;
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(`/api/admin/vendors/${vendorId}/menu`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId: product.id }),
      });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not remove this menu item.");
      setMessage("Menu item removed.");
      if (editingId === product.id) startNew();
      await reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not remove this menu item.");
    } finally {
      setSaving(false);
    }
  }

  async function readImportFile(file: File | undefined) {
    setError("");
    setMessage("");
    setImportRows([]);
    setImportFileName("");
    if (!file) return;
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error("JSON menu files must be 10 MB or smaller.");
      const rows = normalizePlatformMenuJson(await file.text());
      if (rows.length > 1_000) throw new Error("Import at most 1,000 menu items at once.");
      setImportRows(rows);
      setImportFileName(file.name);
      const missingCategories = rows.flatMap((item, index) => item.categoryIsMissing ? [{ item, index }] : []);
      if (!missingCategories.length) {
        setMessage(`${rows.length} menu items are ready to review.`);
        return;
      }
      setSaving(true);
      setMessage(`Asking AI to suggest categories for ${missingCategories.length} menu items…`);
      try {
        const categories = menuCategoryOptions([
          ...products.map((product) => product.menu_category ?? ""),
          ...rows.map((item) => item.menuCategory),
        ]).map((name) => ({ department: "Menu", name }));
        const { suggestions, provider } = await suggestCatalogueFields(
          missingCategories.map(({ item }) => ({
            name: item.name,
            brand: null,
            sizeLabel: null,
            department: "Menu",
            category: null,
          })),
          ["Menu"],
          categories,
        );
        const byIndex = new Map(suggestions.map((suggestion) => [suggestion.index, suggestion.category]));
        const filled = missingCategories.filter((_, index) => Boolean(byIndex.get(index)?.trim())).length;
        setImportRows((current) => current.map((item, index) => {
          if (!item.categoryIsMissing) return item;
          const suggestionIndex = missingCategories.findIndex((entry) => entry.index === index);
          const suggestedCategory = suggestionIndex >= 0 ? byIndex.get(suggestionIndex)?.trim() : "";
          return { ...item, menuCategory: suggestedCategory || "Other", categoryIsMissing: false };
        }));
        setMessage(filled
          ? `${provider} filled or suggested ${filled} menu categories. Review all items before importing.`
          : `${rows.length} items are ready to review; ${provider} found no matching categories.`);
      } catch (reason) {
        setImportRows((current) => current.map((item) => item.categoryIsMissing
          ? { ...item, menuCategory: "Other", categoryIsMissing: false }
          : item));
        setError(`The JSON was read, but AI could not suggest missing categories. Review the items and set categories manually. ${reason instanceof Error ? reason.message : ""}`.trim());
        setMessage(`${rows.length} items were parsed and remain available to review and import.`);
      } finally {
        setSaving(false);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not read this JSON menu.");
    }
  }

  async function importMenu() {
    if (!importRows.length) return;
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(`/api/admin/vendors/${vendorId}/menu`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "import",
          items: importRows.map((item) => ({
            name: item.name,
            description: item.description,
            menuCategory: item.menuCategory,
            priceCents: item.priceCents,
            imageUrl: item.imageUrl,
          })),
        }),
      });
      const body = await response.json() as { imported?: number; error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not import this menu.");
      setMessage(`${body.imported ?? importRows.length} menu items imported.`);
      setImportRows([]);
      setImportFileName("");
      await reload();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not import this menu.");
    } finally {
      setSaving(false);
    }
  }

  return <section className="space-y-5">
    {error && <p role="alert" className="rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]">{error}</p>}
    {message && <p role="status" className="rounded-xl bg-[var(--primary-50)] p-3 text-sm text-[var(--primary-800)]">{message}</p>}
    <div className="card p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-black">{editingId ? "Edit menu item" : "Add a menu item"}</h2>
          <p className="text-sm text-[var(--text-2)]">Menu changes are available to customers as soon as they are saved.</p>
        </div>
        {editingId && <button className="btn btn-secondary" type="button" onClick={startNew}>Cancel edit</button>}
      </div>
      <form className="grid gap-3 sm:grid-cols-2" onSubmit={(event) => void saveItem(event)}>
        <label className="text-sm font-bold">Item name
          <input className="field mt-1" required minLength={2} maxLength={80} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
        </label>
        <label className="text-sm font-bold">Price (R)
          <input className="field mt-1" required type="number" min="0.01" step="0.01" value={form.price} onChange={(event) => setForm({ ...form, price: event.target.value })} />
        </label>
        <label className="text-sm font-bold">Category
          <input className="field mt-1" maxLength={40} value={form.menuCategory} onChange={(event) => setForm({ ...form, menuCategory: event.target.value })} />
        </label>
        <label className="text-sm font-bold">Image URL (HTTPS)
          <input className="field mt-1" type="url" placeholder="https://…" value={form.imageUrl} onChange={(event) => { setImageUrlDirty(true); setForm({ ...form, imageUrl: event.target.value }); }} />
        </label>
        <label className="text-sm font-bold sm:col-span-2">Description
          <textarea className="field mt-1 min-h-20" maxLength={500} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
        </label>
        <label className="text-sm font-bold sm:col-span-2">Or upload an image to replace the URL
          <input className="field mt-1" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setImageFile(event.target.files?.[0] ?? null)} />
          <span className="mt-1 block text-xs font-normal text-[var(--text-2)]">JPEG, PNG, or WebP; maximum 5 MB.</span>
        </label>
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <button className="btn btn-primary" type="submit" disabled={saving}>{saving ? "Saving…" : editingId ? "Save changes" : "Add item"}</button>
          {imageFile && <span className="self-center text-sm text-[var(--text-2)]">{imageFile.name}</span>}
        </div>
      </form>
    </div>

    <div className="card p-4 sm:p-5">
      <h2 className="text-xl font-black">Import menu from JSON</h2>
      <p className="mb-3 text-sm text-[var(--text-2)]">JSON values prefill item name, description, price, category, and optional HTTPS image URL. AI suggests missing menu categories, just like the catalogue importer. Review or edit all fields before importing up to 1,000 items.</p>
      <label className="block text-sm font-bold">JSON menu file
        <input className="field mt-1" type="file" accept="application/json,.json" disabled={saving} onChange={(event) => {
          void readImportFile(event.target.files?.[0]);
          event.currentTarget.value = "";
        }} />
      </label>
      {importRows.length > 0 && <div className="mt-3 rounded-xl bg-[var(--bg)] p-3">
        <p className="font-bold">{importFileName}: {importRows.length} items ready to import</p>
        <div className="mt-3 max-h-[60vh] space-y-3 overflow-y-auto">
          {importRows.map((item, index) => <article key={`${item.name}-${index}`} className="grid gap-2 rounded-lg border border-[var(--border)] bg-white p-3 sm:grid-cols-2">
            <label className="text-xs font-bold">Item name
              <input className="field mt-1" required minLength={2} maxLength={80} value={item.name} onChange={(event) => setImportRows((current) => current.map((row, rowIndex) => rowIndex === index ? { ...row, name: event.target.value } : row))} />
            </label>
            <label className="text-xs font-bold">Category
              <input className="field mt-1" maxLength={40} value={item.menuCategory} onChange={(event) => setImportRows((current) => current.map((row, rowIndex) => rowIndex === index ? { ...row, menuCategory: event.target.value, categoryIsMissing: false } : row))} />
            </label>
            <label className="text-xs font-bold">Price (R)
              <input className="field mt-1" type="number" min="0.01" step="0.01" value={(item.priceCents / 100).toFixed(2)} onChange={(event) => setImportRows((current) => current.map((row, rowIndex) => rowIndex === index
                ? { ...row, priceCents: Math.round(Number(event.target.value) * 100) }
                : row))} />
            </label>
            <label className="text-xs font-bold">Image URL (HTTPS)
              <input className="field mt-1" type="url" value={item.imageUrl ?? ""} onChange={(event) => setImportRows((current) => current.map((row, rowIndex) => rowIndex === index
                ? { ...row, imageUrl: event.target.value || null }
                : row))} />
            </label>
            <label className="text-xs font-bold sm:col-span-2">Description
              <textarea className="field mt-1 min-h-16" maxLength={500} value={item.description} onChange={(event) => setImportRows((current) => current.map((row, rowIndex) => rowIndex === index
                ? { ...row, description: event.target.value }
                : row))} />
            </label>
            {item.imageUrl && <a className="text-xs font-bold text-[var(--primary-700)] underline sm:col-span-2" href={item.imageUrl} target="_blank" rel="noreferrer">View image URL</a>}
          </article>)}
        </div>
        <button className="btn btn-primary mt-3" type="button" disabled={saving} onClick={() => void importMenu()}>{saving ? "Working…" : `Import ${importRows.length} items`}</button>
      </div>}
    </div>

    <div>
      <h2 className="mb-3 text-xl font-black">{businessName} menu</h2>
      {loading ? <div className="card p-5"><Loader size={42} label="Loading menu…" className="fm-loader--block" /></div> : products.length === 0
        ? <p className="card p-5 text-[var(--text-2)]">No menu items yet.</p>
        : <div className="space-y-2">{products.map((product) => <article key={product.id} className="card flex flex-wrap items-center gap-3 p-3 sm:p-4">
          {product.imageUrl && <Image src={product.imageUrl} alt="" width={64} height={64} unoptimized className="h-16 w-16 rounded-lg object-cover" />}
          <div className="min-w-[180px] flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-bold">{displayProductName(product.name)}</h3>
              <span className="rounded-full bg-[var(--bg)] px-2 py-1 text-xs capitalize">{product.menu_category ?? "Other"}</span>
              {!product.is_available && <span className="text-xs font-bold text-[var(--warn)]">Unavailable</span>}
            </div>
            <p className="text-sm text-[var(--text-2)]">{zar(product.price_cents)}{product.description ? ` · ${product.description}` : ""}</p>
            {product.imageUrl && <a className="text-xs text-[var(--primary-700)] underline" href={product.imageUrl} target="_blank" rel="noreferrer">View image</a>}
          </div>
          <div className="flex gap-2">
            <button className="btn btn-secondary" type="button" disabled={saving} onClick={() => edit(product)}>Edit</button>
            <button className="btn btn-secondary" type="button" disabled={saving} onClick={() => void removeItem(product)}>Remove</button>
          </div>
        </article>)}</div>}
    </div>
  </section>;
}
