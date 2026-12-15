"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { zar } from "@/lib/money";
import { clearClientReadCache } from "@/lib/client-read-cache";
import { filterVendorMenuCatalogueProducts } from "@/lib/vendor-menu-catalogue-filter";

type Department = { id: string; name: string; sort_order: number };
type Category = { id: string; department_id: string; name: string; sort_order: number };
type CatalogueProduct = {
  id: string;
  name: string;
  description: string | null;
  brand: string | null;
  size_label: string | null;
  barcode: string | null;
  external_id: string | null;
  price_cents: number;
  department_id: string | null;
  category_id: string | null;
  image_url: string | null;
};
type Catalogue = {
  departments: Department[];
  categories: Category[];
  products: CatalogueProduct[];
  addedCatalogueProductIds: string[];
};

const EMPTY_PRODUCTS: CatalogueProduct[] = [];

export function VendorMenuCatalogue() {
  const [catalogue, setCatalogue] = useState<Catalogue | null>(null);
  const [departmentId, setDepartmentId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [search, setSearch] = useState("");
  const [addingId, setAddingId] = useState("");
  const [addedIds, setAddedIds] = useState<Set<string>>(() => new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    void fetch("/api/vendor/menu/catalogue", { cache: "no-store" }).then(async (response) => {
      const body = await response.json() as Catalogue & { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not load the shop catalogue.");
      if (active) {
        setCatalogue(body);
        setDepartmentId(body.departments[0]?.id ?? "");
        setAddedIds(new Set(body.addedCatalogueProductIds));
      }
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : "Could not load the shop catalogue.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);

  const departments = catalogue?.departments ?? [];
  const categories = catalogue?.categories ?? [];
  const products = catalogue?.products ?? EMPTY_PRODUCTS;
  const counts = useMemo(() => {
    const result = new Map<string, number>();
    for (const product of products) {
      if (product.department_id) result.set(product.department_id, (result.get(product.department_id) ?? 0) + 1);
    }
    return result;
  }, [products]);
  const visibleCategories = categories.filter((category) => category.department_id === departmentId);
  const query = search.trim().toLocaleLowerCase();
  const visibleProducts = filterVendorMenuCatalogueProducts(
    products,
    search,
    departmentId,
    categoryId,
    departments,
    categories,
  );

  async function addProduct(product: CatalogueProduct) {
    if (addingId) return;
    setAddingId(product.id);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/vendor/menu/catalogue", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ catalogueProductId: product.id }),
      });
      const body = await response.json() as { productId?: string; error?: string };
      if (!response.ok || !body.productId) throw new Error(body.error ?? "Could not add this catalogue item.");
      setAddedIds((current) => new Set(current).add(product.id));
      setMessage(`${product.name} added to your menu.`);
      clearClientReadCache();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not add this catalogue item.");
    } finally {
      setAddingId("");
    }
  }

  return <main className="vendor-page mx-auto min-h-screen max-w-5xl px-4 py-6 pb-32">
    <Link href="/vendor/menu" className="font-bold text-[var(--primary-700)]">{"<"} Menu</Link>
    <p className="vendor-page-kicker">Your storefront</p>
    <h1 className="my-2 text-3xl font-black">Browse the shop catalogue</h1>
    <p className="mb-5 text-sm text-[var(--text-2)]">Choose products from the master catalogue to add them to your menu. Prices and photos come from the catalogue.</p>
    {error && <p className="mb-4 rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]" role="alert">{error}</p>}
    {message && <p className="mb-4 rounded-xl bg-[var(--success-bg)] p-3 text-sm text-[var(--success)]" role="status">{message}</p>}
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <label className="min-w-56 flex-1 text-sm font-semibold">Search products
        <input className="field mt-1" aria-label="Search catalogue products" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name, brand, size, department, category or barcode" />
      </label>
      {search && <button type="button" className="btn btn-secondary" onClick={() => setSearch("")}>Clear search</button>}
      <Link href="/vendor/menu" className="btn btn-primary">Done</Link>
    </div>
    {loading ? <p className="card p-5 text-sm text-[var(--text-2)]">Loading catalogue departments and products…</p> : <>
      {departments.length === 0 && <p className="card p-5 text-sm text-[var(--text-2)]">No active catalogue departments are available yet.</p>}
      <nav aria-label="Catalogue departments" className="mb-5 flex gap-2 overflow-x-auto pb-2">
        {departments.map((department) => <button
          type="button"
          key={department.id}
          aria-pressed={departmentId === department.id && !query}
          className={`shrink-0 rounded-full border px-4 py-2 text-sm font-semibold ${departmentId === department.id && !query ? "border-[var(--primary-700)] bg-[var(--primary-700)] text-white" : "border-[var(--line)] bg-white"}`}
          onClick={() => { setDepartmentId(department.id); setCategoryId(""); setSearch(""); }}
        >{department.name}<span className="ml-2 opacity-70">{counts.get(department.id) ?? 0}</span></button>)}
      </nav>
      {!query && visibleCategories.length > 0 && <div aria-label="Catalogue categories" className="mb-5 flex flex-wrap gap-2">
        <button type="button" aria-pressed={!categoryId} className={`rounded-full px-3 py-1.5 text-sm ${!categoryId ? "bg-[var(--primary-50)] font-bold text-[var(--primary-700)]" : "bg-[var(--bg)]"}`} onClick={() => setCategoryId("")}>All categories</button>
        {visibleCategories.map((category) => <button type="button" key={category.id} aria-pressed={categoryId === category.id} className={`rounded-full px-3 py-1.5 text-sm ${categoryId === category.id ? "bg-[var(--primary-50)] font-bold text-[var(--primary-700)]" : "bg-[var(--bg)]"}`} onClick={() => setCategoryId(category.id)}>{category.name}</button>)}
      </div>}
      <p className="mb-3 text-sm text-[var(--text-2)]" aria-live="polite">
        {query ? `${visibleProducts.length} search result(s) across the catalogue` : `${visibleProducts.length} product(s) in ${departments.find((department) => department.id === departmentId)?.name ?? "this department"}`}
      </p>
      {visibleProducts.length ? <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {visibleProducts.map((product) => {
          const added = addedIds.has(product.id);
          const category = categories.find((entry) => entry.id === product.category_id);
          return <article className="card flex min-w-0 flex-col overflow-hidden p-3" key={product.id}>
            {product.image_url
              ? <Image className="mb-3 h-40 w-full rounded-xl bg-[var(--bg)] object-contain" src={product.image_url} alt="" width={320} height={160} unoptimized loading="lazy" />
              : <div className="mb-3 grid h-40 place-items-center rounded-xl bg-[var(--bg)] text-sm text-[var(--muted)]">No product image</div>}
            <div className="min-w-0 flex-1">
              <p className="mb-1 text-xs text-[var(--text-2)]">{category?.name ?? departments.find((entry) => entry.id === product.department_id)?.name ?? "Catalogue product"}</p>
              <h2 className="font-bold leading-snug">{product.name}</h2>
              {(product.brand || product.size_label) && <p className="mt-1 text-sm text-[var(--text-2)]">{[product.brand, product.size_label].filter(Boolean).join(" · ")}</p>}
              {product.description && <p className="mt-1 line-clamp-2 text-sm text-[var(--text-2)]">{product.description}</p>}
            </div>
            <div className="mt-3 flex items-center justify-between gap-2">
              <strong>{product.price_cents > 0 ? zar(product.price_cents) : "Price unavailable"}</strong>
              <button type="button" className="btn btn-primary" disabled={added || addingId === product.id || Boolean(addingId) || product.price_cents < 1} onClick={() => void addProduct(product)}>
                {added ? "Added" : addingId === product.id ? "Adding…" : "Add to menu"}
              </button>
            </div>
          </article>;
        })}
      </div> : <p className="card p-5 text-sm text-[var(--text-2)]">{query ? "No catalogue products match that search." : "No products are in this department yet."}</p>}
    </>}
  </main>;
}
