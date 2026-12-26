"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { Loader } from "@/components/ui/loader";
import { zar } from "@/lib/money";
import { displayProductName } from "@/lib/product-display";
import { groupByMenuCategory } from "@/lib/menu-categories";
import { parseVendorMenuJson, type VendorMenuImportItem } from "@/lib/vendor-menu-import";
import { cachedFetch, clearClientReadCache, peekCachedJson } from "@/lib/client-read-cache";
import { shopCatalogueDepartmentLabel } from "@/lib/shop-catalogue-labels";

type Product = { id: string; name: string; description: string | null; menu_category: string; subcategory_id: string | null; price_cents: number; is_available: boolean; track_stock: boolean; stock_count: number | null; ready_now: boolean; prep_minutes: number | null; catalogue_product_id: string | null; livestock_category_id?: string | null; available_for_delivery: boolean; available_for_collection: boolean; product_images: { url: string }[] };
type Department = { id: string; name: string };
type Category = { id: string; department_id: string; name: string };
type Subcategory = { id: string; category_id: string; name: string };
type ImportRow = VendorMenuImportItem & { departmentId: string; categoryId: string; subcategoryId: string };
export function MenuList() {
  const cachedMenu = peekCachedJson<{
    products?: Product[];
    canManageManualMenu?: boolean;
    localMarketMode?: boolean;
    livestockMode?: boolean;
    departments?: Department[];
    categories?: Category[];
    subcategories?: Subcategory[];
  }>("/api/vendor/menu");
  const [products, setProducts] = useState<Product[]>(cachedMenu?.products ?? []);
  const [departments, setDepartments] = useState<Department[]>(cachedMenu?.departments ?? []);
  const [categories, setCategories] = useState<Category[]>(cachedMenu?.categories ?? []);
  const [subcategories, setSubcategories] = useState<Subcategory[]>(cachedMenu?.subcategories ?? []);
  const [canManageManualMenu, setCanManageManualMenu] = useState(cachedMenu?.canManageManualMenu);
  const [localMarketMode, setLocalMarketMode] = useState(cachedMenu?.localMarketMode ?? false);
  const [livestockMode, setLivestockMode] = useState(cachedMenu?.livestockMode ?? false);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [updatingAll, setUpdatingAll] = useState(false);
  const [updatingProducts, setUpdatingProducts] = useState<Set<string>>(() => new Set());
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState("");
  const [importMessage, setImportMessage] = useState("");
  const [importError, setImportError] = useState("");
  const [importRows, setImportRows] = useState<ImportRow[]>([]);
  const [loading, setLoading] = useState(!cachedMenu);
  const reload = () => cachedFetch("/api/vendor/menu").then(async (response) => {
    const body = await response.json() as {
      products?: Product[];
      canManageManualMenu?: boolean;
      localMarketMode?: boolean;
      livestockMode?: boolean;
      departments?: Department[];
      categories?: Category[];
      subcategories?: Subcategory[];
      error?: string;
    };
    if (!response.ok) throw new Error(body.error ?? "Could not load menu.");
    setProducts(body.products ?? []);
    setDepartments(body.departments ?? []);
    setCategories(body.categories ?? []);
    setSubcategories(body.subcategories ?? []);
    setCanManageManualMenu(body.canManageManualMenu);
    setLocalMarketMode(body.localMarketMode === true);
    setLivestockMode(body.livestockMode === true);
  }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load menu.")).finally(() => setLoading(false));
  useEffect(() => { void reload(); }, []);
  async function importMenuJson(file?: File) {
    if (!file || importing || updatingAll) return;
    setImportError("");
    setImportMessage("");
    setImportProgress("");
    try {
      if (!file.name.toLowerCase().endsWith(".json")) throw new Error("Choose a .json file.");
      if (file.size > 1_000_000) throw new Error("JSON files must be smaller than 1 MB.");
      const items = parseVendorMenuJson(await file.text());
      setImportRows(items.map((item) => ({ ...item, departmentId: "", categoryId: "", subcategoryId: "" })));
      setImportMessage(`${items.length} items parsed. Assign a department, category and subcategory to each item before importing.`);
    } catch (reason) {
      setImportRows([]);
      setImportError(reason instanceof Error ? reason.message : "Could not import this JSON file.");
    }
  }
  function updateImportRow(index: number, changes: Partial<ImportRow>) {
    setImportRows((rows) => rows.map((row, rowIndex) => rowIndex === index ? { ...row, ...changes } : row));
  }
  async function submitMenuImport() {
    if (!importRows.length || importing || updatingAll) return;
    const incompleteIndex = importRows.findIndex((row) => {
      const category = categories.find((item) => item.id === row.categoryId);
      const subcategory = subcategories.find((item) => item.id === row.subcategoryId);
      return !departments.some((item) => item.id === row.departmentId)
        || !category
        || category.department_id !== row.departmentId
        || !subcategory
        || subcategory.category_id !== category.id;
    });
    if (incompleteIndex >= 0) {
      setImportError(`Choose a valid department, category and subcategory for item ${incompleteIndex + 1}.`);
      return;
    }
    setImporting(true);
    setImportError("");
    setImportMessage("");
    setImportProgress(`Uploading and importing ${importRows.length} menu items…`);
    try {
      const response = await fetch("/api/vendor/menu/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: importRows }),
      });
      const result = await response.json() as {
        importedCount?: number;
        failures?: { index: number; name: string; error: string }[];
        error?: string;
      };
      if (!response.ok && !result.failures) throw new Error(result.error ?? "Could not import the menu items.");
      const imported = result.importedCount ?? 0;
      const failures = result.failures ?? [];

      if (imported > 0) {
        clearClientReadCache();
        await reload();
        const failedIndexes = new Set(failures.map((failure) => failure.index));
        setImportRows((rows) => rows.filter((_, index) => failedIndexes.has(index)));
      }
      if (failures.length) {
        const remaining = failures.length > 5 ? `\nAnd ${failures.length - 5} more failure(s).` : "";
        const details = failures.slice(0, 5).map((failure) => `Item ${failure.index + 1} (${failure.name}): ${failure.error}`).join("\n");
        setImportError(`${imported} of ${importRows.length} items imported. Successful items were kept; failed items:\n${details}${remaining}`);
      } else {
        setImportMessage(`Added ${imported} item${imported === 1 ? "" : "s"} to your menu.`);
      }
    } catch (reason) {
      setImportError(reason instanceof Error ? reason.message : "Could not import this JSON file.");
    } finally {
      setImporting(false);
      setImportProgress("");
    }
  }
  async function toggle(product: Product, patch: Partial<Product>) {
    if (updatingProducts.has(product.id) || updatingAll || importing) return;
    const before = products.find((item) => item.id === product.id);
    if (!before) return;
    setUpdatingProducts((current) => new Set(current).add(product.id));
    setError("");
    setProducts((current) => current.map((item) => item.id === product.id ? { ...item, ...patch } : item));
    try {
      const response = await fetch("/api/vendor/menu", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ productId: product.id, ...patch }) });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not update item.");
      clearClientReadCache();
    } catch (reason) {
      setProducts((current) => current.map((item) => item.id === product.id ? before : item));
      setError(reason instanceof Error ? reason.message : "Could not update item.");
    } finally {
      setUpdatingProducts((current) => {
        const next = new Set(current);
        next.delete(product.id);
        return next;
      });
    }
  }
  async function sellOutAll() {
    if (importing) return;
    setError("");
    setUpdatingAll(true);
    try {
      const results = await Promise.all(products.map((product) => fetch("/api/vendor/menu", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId: product.id, is_available: false }),
      })));
      if (results.some((response) => !response.ok)) {
        setError("Some items could not be updated. Refresh and try again.");
        await reload();
        return;
      }
      await reload();
    } catch {
      setError("Could not update all items. Check your connection and try again.");
    } finally {
      setUpdatingAll(false);
    }
  }
  const search = query.trim().toLowerCase();
  const visible = products.filter((product) => product.name.toLowerCase().includes(search) || product.menu_category.toLowerCase().includes(search));
  const groups = groupByMenuCategory(visible);
  return <section className="vendor-menu-list">
    <div className="vendor-menu-toolbar mb-4 flex flex-wrap items-center justify-between gap-3">
      <input className="field min-w-48 flex-1" aria-label="Search menu" placeholder="Search menu" value={query} onChange={(event) => setQuery(event.target.value)} />
      <Link className="btn btn-primary" href={localMarketMode ? "/vendor/fresh-market" : canManageManualMenu || livestockMode ? "/vendor/menu/new" : "/vendor/menu/catalogue"}>{localMarketMode
        ? "Add produce listing"
        : livestockMode ? "Add live stock listing" : canManageManualMenu === false ? "Add from catalogue" : "+ Add item"}</Link>
      {canManageManualMenu === true && !localMarketMode && <label className="btn btn-primary cursor-pointer">
        {importing ? "Importing…" : "Upload JSON"}
        <input
          className="sr-only"
          type="file"
          accept=".json,application/json"
          aria-label="Upload menu JSON"
          disabled={importing || updatingAll}
          onChange={(event) => {
            const input = event.currentTarget;
            void importMenuJson(input.files?.[0]).finally(() => { input.value = ""; });
          }}
        />
      </label>}
    </div>
    {error && <p role="alert" className="mb-4 rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]">{error}</p>}
    {canManageManualMenu === true && !localMarketMode && <details className="mb-4 rounded-xl border border-[var(--line)] p-3 text-sm">
      <summary className="cursor-pointer font-bold">JSON format and import behavior</summary>
      <p className="mt-2 text-[var(--text-2)]">Upload a JSON array or an object with an <code>items</code> array. Price is in Rand. After upload, assign each item a department, a category from that department, and a subcategory from that category before importing. Existing items are kept.</p>
      <pre className="mt-2 overflow-auto rounded-lg bg-[var(--surface-2)] p-3 text-xs">{`{
  "items": [
    {
      "name": "Chicken Kotas",
      "description": "Chicken, chips and sauce",
      "menuCategory": "Kotas",
      "price": "R77.00"
    }
  ]
}`}</pre>
    </details>}
    {importRows.length > 0 && canManageManualMenu === true && !localMarketMode && <section className="card mb-4 space-y-3 p-4">
      <div>
        <h2 className="font-bold">Review imported items</h2>
        <p className="text-sm text-[var(--text-2)]">Choose each item’s department, then its category, then its subcategory. Nothing is imported until you confirm below.</p>
      </div>
      <div className="max-h-[65vh] space-y-3 overflow-y-auto">
        {importRows.map((row, index) => <article key={`${row.name}-${index}`} className="grid gap-3 rounded-xl border border-[var(--line)] p-3 sm:grid-cols-2">
          <label className="text-sm font-semibold">Item name
            <input className="field mt-1" required minLength={2} maxLength={80} value={row.name} onChange={(event) => updateImportRow(index, { name: event.target.value })} />
          </label>
          <label className="text-sm font-semibold">Menu display category
            <input className="field mt-1" required maxLength={40} value={row.menuCategory} onChange={(event) => updateImportRow(index, { menuCategory: event.target.value })} />
          </label>
          <label className="text-sm font-semibold">Department
            <select className="field mt-1" required value={row.departmentId} onChange={(event) => updateImportRow(index, {
              departmentId: event.target.value,
              categoryId: "",
              subcategoryId: "",
            })}>
              <option value="">Choose department</option>
              {departments.map((department) => <option value={department.id} key={department.id}>{shopCatalogueDepartmentLabel(department.name)}</option>)}
            </select>
          </label>
          <label className="text-sm font-semibold">Category
            <select className="field mt-1" required disabled={!row.departmentId} value={row.categoryId} onChange={(event) => updateImportRow(index, {
              categoryId: event.target.value,
              subcategoryId: "",
            })}>
              <option value="">Choose category</option>
              {categories.filter((category) => category.department_id === row.departmentId).map((category) => <option value={category.id} key={category.id}>{category.name}</option>)}
            </select>
          </label>
          <label className="text-sm font-semibold">Subcategory
            <select className="field mt-1" required disabled={!row.categoryId} value={row.subcategoryId} onChange={(event) => updateImportRow(index, { subcategoryId: event.target.value })}>
              <option value="">Choose subcategory</option>
              {subcategories.filter((subcategory) => subcategory.category_id === row.categoryId).map((subcategory) => <option value={subcategory.id} key={subcategory.id}>{subcategory.name}</option>)}
            </select>
          </label>
          <label className="text-sm font-semibold">Price (R)
            <input className="field mt-1" required type="number" min="0.01" step="0.01" value={(row.priceCents / 100).toFixed(2)} onChange={(event) => updateImportRow(index, { priceCents: Math.round(Number(event.target.value) * 100) })} />
          </label>
          <label className="text-sm font-semibold sm:col-span-2">Description
            <textarea className="field mt-1" rows={2} maxLength={500} value={row.description} onChange={(event) => updateImportRow(index, { description: event.target.value })} />
          </label>
        </article>)}
      </div>
      <button className="btn btn-primary" type="button" disabled={importing || updatingAll} onClick={() => void submitMenuImport()}>
        {importing ? "Importing…" : `Import ${importRows.length} items`}
      </button>
    </section>}
    {importProgress && <p className="mb-3 text-sm text-[var(--text-2)]" role="status">{importProgress}</p>}
    {importMessage && <p className="mb-3 rounded-xl bg-[var(--success-bg)] p-3 text-sm text-[var(--success)]" role="status">{importMessage}</p>}
    {importError && <p className="mb-3 whitespace-pre-line rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]" role="alert">{importError}</p>}
    {loading ? <Loader size={72} label="Loading menu…" className="fm-loader--block" /> : products.length ? <>
      {visible.length ? <div className="vendor-menu-categories space-y-6">{groups.map((group) => <section className="vendor-menu-category" key={group.category}>
        <h2 className="mb-3 text-lg font-extrabold">{group.category}</h2>
        <div className="space-y-3">{group.products.map((product) => {
          const itemFulfilment = [
            product.available_for_delivery ? "Delivery" : null,
            product.available_for_collection ? "Collection" : null,
          ].filter(Boolean).join(" · ");
          const productName = displayProductName(product.name);
          return <article key={product.id} className="vendor-menu-item card">
          <Link className="vendor-menu-product" href={`/vendor/menu/${product.id}`}>
            {product.product_images[0]?.url
              ? <Image className="h-16 w-16 rounded-xl object-cover" src={product.product_images[0].url} alt="" width={64} height={64} unoptimized loading="lazy" decoding="async" />
              : <span className="grid h-16 w-16 place-items-center rounded-xl bg-[var(--primary-50)] text-2xl">🍽️</span>}
            <span className="min-w-0"><span className="block truncate font-bold">{productName}</span><span className="block text-sm text-[var(--text-2)]">{zar(product.price_cents)}{product.track_stock ? ` · ${product.stock_count ?? 0} in stock` : " · no stock limit"}</span><span className="block text-xs text-[var(--text-2)]">{product.ready_now ? "Ready now" : product.prep_minutes === null ? "Shop prep time" : `${product.prep_minutes} min prep`} · {itemFulfilment}</span>{!product.subcategory_id && (product.catalogue_product_id
              ? <span className="mt-1 block text-xs text-[var(--text-2)]">Catalogue classification needs admin review.</span>
              : <span className="mt-1 block text-xs font-bold text-[var(--danger)]">Unassigned — choose a subcategory</span>)}</span>
          </Link>
          <div className="vendor-menu-controls">
            <label className="vendor-menu-control">
              <span className="vendor-menu-control-copy"><strong>Ordering</strong><small>{updatingProducts.has(product.id) ? "Updating…" : product.is_available ? "Customers can order this item" : "Hidden from the menu"}</small></span>
              <input type="checkbox" aria-busy={updatingProducts.has(product.id)} aria-label={`Allow customers to order ${productName}`} disabled={updatingAll || updatingProducts.has(product.id)} checked={product.is_available} onChange={(event) => void toggle(product, { is_available: event.target.checked })} />
            </label>
            {localMarketMode
              ? <div className="vendor-menu-control"><span className="vendor-menu-control-copy"><strong>Produce listing</strong><small>Category and bundle are shown to customers</small></span></div>
              : canManageManualMenu === false || product.catalogue_product_id
              ? <div className="vendor-menu-control"><span className="vendor-menu-control-copy"><strong>Ready now</strong><small>Catalogue items are ready immediately</small></span></div>
              : <label className="vendor-menu-control">
                <span className="vendor-menu-control-copy"><strong>Ready now</strong><small>{updatingProducts.has(product.id) ? "Updating…" : product.ready_now ? "Available immediately" : "Preparation time applies"}</small></span>
                <input type="checkbox" aria-busy={updatingProducts.has(product.id)} aria-label={`Mark ${productName} ready now`} disabled={updatingAll || updatingProducts.has(product.id)} checked={product.ready_now} onChange={(event) => void toggle(product, { ready_now: event.target.checked })} />
              </label>}
          </div>
        </article>;
        })}</div>
      </section>)}</div> : <p className="card p-5 text-[var(--text-2)]">No menu items match “{query}”.</p>}
      <div className="vendor-menu-bulk-action">
        <p>Temporarily stop ordering for every menu item.</p>
        <button className="vendor-menu-sellout" type="button" aria-busy={updatingAll} disabled={updatingAll || importing || updatingProducts.size > 0} onClick={() => void sellOutAll()}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V4h4v3m3 0-.8 13H7.8L7 7m3 4v5m4-5v5" /></svg>
          {updatingAll ? "Updating menu…" : "Mark all items sold out"}
        </button>
      </div>
    </> : <p className="card p-5 text-[var(--text-2)]">{canManageManualMenu === false
      ? "Your menu is empty. Add products from the catalogue using the button above; catalogue products include their details and photos."
      : localMarketMode ? "No produce listings yet. Add your first category, bundle size, price and photo."
        : "No menu items yet. Add your first item and its photo."}</p>}
  </section>;
}
