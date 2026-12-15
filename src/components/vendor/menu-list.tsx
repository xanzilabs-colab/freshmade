"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { zar } from "@/lib/money";
import { groupByMenuCategory } from "@/lib/menu-categories";
import { cachedFetch, clearClientReadCache, peekCachedJson } from "@/lib/client-read-cache";

type Product = { id: string; name: string; description: string | null; menu_category: string; price_cents: number; is_available: boolean; track_stock: boolean; stock_count: number | null; ready_now: boolean; prep_minutes: number | null; available_for_delivery: boolean; available_for_collection: boolean; product_images: { url: string }[] };
export function MenuList() {
  const cachedMenu = peekCachedJson<{ products?: Product[]; canManageManualMenu?: boolean }>("/api/vendor/menu");
  const [products, setProducts] = useState<Product[]>(cachedMenu?.products ?? []);
  const [canManageManualMenu, setCanManageManualMenu] = useState(cachedMenu?.canManageManualMenu);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [updatingAll, setUpdatingAll] = useState(false);
  const [updatingProducts, setUpdatingProducts] = useState<Set<string>>(() => new Set());
  const [loading, setLoading] = useState(!cachedMenu);
  const reload = () => cachedFetch("/api/vendor/menu").then(async (response) => {
    const body = await response.json() as { products?: Product[]; canManageManualMenu?: boolean; error?: string };
    if (!response.ok) throw new Error(body.error ?? "Could not load menu.");
    setProducts(body.products ?? []);
    setCanManageManualMenu(body.canManageManualMenu);
  }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load menu.")).finally(() => setLoading(false));
  useEffect(() => { void reload(); }, []);
  async function toggle(product: Product, patch: Partial<Product>) {
    if (updatingProducts.has(product.id) || updatingAll) return;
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
    setError("");
    setUpdatingAll(true);
    try {
      const results = await Promise.all(products.map((product) => fetch("/api/vendor/menu", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId: product.id, is_available: false, track_stock: true, stock_count: 0 }),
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
      <Link className="btn btn-primary" href="/vendor/menu/new">{canManageManualMenu === false ? "Add from catalogue" : "+ Add item"}</Link>
    </div>
    {error && <p role="alert" className="mb-4 rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]">{error}</p>}
    {loading ? <div className="space-y-3" aria-label="Loading menu"><div className="skeleton h-24 rounded-2xl" /><div className="skeleton h-24 rounded-2xl" /></div> : products.length ? <>
      {visible.length ? <div className="vendor-menu-categories space-y-6">{groups.map((group) => <section className="vendor-menu-category" key={group.category}>
        <h2 className="mb-3 text-lg font-extrabold">{group.category}</h2>
        <div className="space-y-3">{group.products.map((product) => {
          const itemFulfilment = [
            product.available_for_delivery ? "Delivery" : null,
            product.available_for_collection ? "Collection" : null,
          ].filter(Boolean).join(" · ");
          return <article key={product.id} className="vendor-menu-item card">
          <Link className="vendor-menu-product" href={`/vendor/menu/${product.id}`}>
            {product.product_images[0]?.url
              ? <Image className="h-16 w-16 rounded-xl object-cover" src={product.product_images[0].url} alt="" width={64} height={64} unoptimized loading="lazy" decoding="async" />
              : <span className="grid h-16 w-16 place-items-center rounded-xl bg-[var(--primary-50)] text-2xl">🍽️</span>}
            <span className="min-w-0"><span className="block truncate font-bold">{product.name}</span><span className="block text-sm text-[var(--text-2)]">{zar(product.price_cents)}{product.track_stock ? ` · ${product.stock_count ?? 0} in stock` : " · no stock limit"}</span><span className="block text-xs text-[var(--text-2)]">{product.ready_now ? "Ready now" : product.prep_minutes === null ? "Shop prep time" : `${product.prep_minutes} min prep`} · {itemFulfilment}</span></span>
          </Link>
          <div className="vendor-menu-controls">
            <label className="vendor-menu-control">
              <span className="vendor-menu-control-copy"><strong>Ordering</strong><small>{updatingProducts.has(product.id) ? "Updating…" : product.is_available ? "Customers can order this item" : "Hidden from the menu"}</small></span>
              <input type="checkbox" aria-busy={updatingProducts.has(product.id)} aria-label={`Allow customers to order ${product.name}`} disabled={updatingAll || updatingProducts.has(product.id)} checked={product.is_available} onChange={(event) => void toggle(product, { is_available: event.target.checked })} />
            </label>
            <label className="vendor-menu-control">
              <span className="vendor-menu-control-copy"><strong>Ready now</strong><small>{updatingProducts.has(product.id) ? "Updating…" : product.ready_now ? "Available immediately" : "Preparation time applies"}</small></span>
              <input type="checkbox" aria-busy={updatingProducts.has(product.id)} aria-label={`Mark ${product.name} ready now`} disabled={updatingAll || updatingProducts.has(product.id)} checked={product.ready_now} onChange={(event) => void toggle(product, { ready_now: event.target.checked })} />
            </label>
          </div>
        </article>;
        })}</div>
      </section>)}</div> : <p className="card p-5 text-[var(--text-2)]">No menu items match “{query}”.</p>}
      <div className="vendor-menu-bulk-action">
        <p>Temporarily stop ordering for every menu item.</p>
        <button className="vendor-menu-sellout" type="button" aria-busy={updatingAll} disabled={updatingAll || updatingProducts.size > 0} onClick={() => void sellOutAll()}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V4h4v3m3 0-.8 13H7.8L7 7m3 4v5m4-5v5" /></svg>
          {updatingAll ? "Updating menu…" : "Mark all items sold out"}
        </button>
      </div>
    </> : <p className="card p-5 text-[var(--text-2)]">{canManageManualMenu === false
      ? "Your menu is empty. Add products from the catalogue using the button above; catalogue products include their details and photos."
      : "No menu items yet. Add your first item and its photo."}</p>}
  </section>;
}
