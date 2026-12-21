"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { zar } from "@/lib/money";
import { Loader } from "@/components/ui/loader";
import { clearClientReadCache } from "@/lib/client-read-cache";
import { filterVendorMenuCatalogueProducts } from "@/lib/vendor-menu-catalogue-filter";

type Department = { id: string; name: string; sort_order: number };
type Category = { id: string; department_id: string; name: string; sort_order: number };
type Subcategory = { id: string; category_id: string; name: string; sort_order: number };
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
  subcategory_id: string | null;
  image_url: string | null;
};
type Catalogue = {
  departments: Department[];
  categories: Category[];
  subcategories: Subcategory[];
  products: CatalogueProduct[];
  addedCatalogueProductIds: string[];
};

const EMPTY_PRODUCTS: CatalogueProduct[] = [];

export function VendorMenuCatalogue() {
  const [catalogue, setCatalogue] = useState<Catalogue | null>(null);
  const [departmentId, setDepartmentId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [subcategoryId, setSubcategoryId] = useState("");
  const [search, setSearch] = useState("");
  const [addingId, setAddingId] = useState("");
  const [addedIds, setAddedIds] = useState<Set<string>>(() => new Set());
  const [quickStockAdd, setQuickStockAdd] = useState(false);
  const [pendingProduct, setPendingProduct] = useState<CatalogueProduct | null>(null);
  const [stockCount, setStockCount] = useState("");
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
  const subcategories = catalogue?.subcategories ?? [];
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
  ).filter((product) => !subcategoryId || product.subcategory_id === subcategoryId);

  async function addCatalogueProduct(product: CatalogueProduct, count: number) {
    if (addingId) return;
    setAddingId(product.id);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/vendor/menu/catalogue", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ catalogueProductId: product.id, stockCount: count }),
      });
      const body = await response.json() as { productId?: string; error?: string };
      if (!response.ok || !body.productId) throw new Error(body.error ?? "Could not add this catalogue item.");
      setAddedIds((current) => new Set(current).add(product.id));
      setMessage(`${product.name} added with ${count} in stock.`);
      setPendingProduct(null);
      setStockCount("");
      clearClientReadCache();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not add this catalogue item.");
    } finally {
      setAddingId("");
    }
  }

  async function addProduct(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pendingProduct) await addCatalogueProduct(pendingProduct, Number(stockCount));
  }

  const selectedDepartment = departments.find((department) => department.id === departmentId);
  const selectedCategory = categories.find((category) => category.id === categoryId);
  const addedCount = addedIds.size;

  return <main className="vendor-page mx-auto min-h-screen max-w-5xl px-4 py-6 pb-32">
    <Link href="/vendor/menu" className="vendor-catalogue-back">← Back to menu</Link>
    <header className="vendor-catalogue-header">
      <div>
        <p className="vendor-page-kicker">Your storefront</p>
        <h1>Shop catalogue</h1>
        <p>Find products by department, then add them with your current stock.</p>
      </div>
      <Link href="/vendor/menu" className="btn btn-light">Done</Link>
    </header>
    <div className="vendor-catalogue-summary" aria-label="Catalogue overview">
      <div><strong>{departments.length}</strong><span>Departments</span></div>
      <div><strong>{products.length}</strong><span>Products available</span></div>
      <div><strong>{addedCount}</strong><span>Added to your menu</span></div>
    </div>
    {error && <p className="mb-4 rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]" role="alert">{error}</p>}
    {message && <p className="mb-4 rounded-xl bg-[var(--success-bg)] p-3 text-sm text-[var(--success)]" role="status">{message}</p>}
    {loading ? <div className="card p-5"><Loader size={48} label="Loading catalogue…" className="fm-loader--block" /></div> : departments.length === 0
      ? <p className="card p-5 text-sm text-[var(--text-2)]">No active catalogue departments are available yet.</p>
      : <div className="vendor-catalogue-layout">
        <aside className="vendor-catalogue-filters" aria-label="Catalogue filters">
          <label className="vendor-catalogue-search">Search products
            <input className="field" aria-label="Search catalogue products" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name, brand, size, or barcode" />
          </label>
          {search && <button type="button" className="vendor-catalogue-clear" onClick={() => setSearch("")}>Clear search</button>}
          <div className="vendor-catalogue-filter-section vendor-catalogue-departments">
            <h2>Departments</h2>
            <nav aria-label="Catalogue departments">
              <button type="button" className={!query && !departmentId ? "is-selected" : ""} aria-pressed={!query && !departmentId} onClick={() => { setDepartmentId(""); setCategoryId(""); setSubcategoryId(""); }}>
                <span>All departments</span><span>{products.length}</span>
              </button>
              {departments.map((department) => <button
                type="button"
                key={department.id}
                className={!query && departmentId === department.id ? "is-selected" : ""}
                aria-pressed={!query && departmentId === department.id}
                onClick={() => { setDepartmentId(department.id); setCategoryId(""); setSubcategoryId(""); }}
              ><span>{department.name}</span><span>{counts.get(department.id) ?? 0}</span></button>)}
            </nav>
          </div>
          {!query && visibleCategories.length > 0 && <div className="vendor-catalogue-filter-section vendor-catalogue-categories">
            <h2>Categories</h2>
            <nav aria-label="Catalogue categories">
              <button type="button" className={!categoryId ? "is-selected" : ""} aria-pressed={!categoryId} onClick={() => { setCategoryId(""); setSubcategoryId(""); }}>All categories</button>
              {visibleCategories.map((category) => <button type="button" key={category.id} className={categoryId === category.id ? "is-selected" : ""} aria-pressed={categoryId === category.id} onClick={() => { setCategoryId(category.id); setSubcategoryId(""); }}>{category.name}</button>)}
            </nav>
          </div>}
          {!query && categoryId && subcategories.filter((item) => item.category_id === categoryId).length > 0 && <div className="vendor-catalogue-filter-section vendor-catalogue-subcategories">
            <h2>Subcategories</h2>
            <nav aria-label="Catalogue subcategories">
              <button type="button" className={!subcategoryId ? "is-selected" : ""} aria-pressed={!subcategoryId} onClick={() => setSubcategoryId("")}>All subcategories</button>
              {subcategories.filter((item) => item.category_id === categoryId).map((item) => <button type="button" key={item.id} className={subcategoryId === item.id ? "is-selected" : ""} aria-pressed={subcategoryId === item.id} onClick={() => setSubcategoryId(item.id)}>{item.name}</button>)}
            </nav>
          </div>}
        </aside>

        <section className="vendor-catalogue-results" aria-label="Catalogue products">
          <header className="vendor-catalogue-results-heading">
            <div>
              <p className="vendor-page-kicker">{query ? "Search results" : selectedDepartment?.name ?? "All departments"}</p>
              <h2>{selectedCategory?.name ?? (query ? "Matching products" : "Choose products")}</h2>
            </div>
            <span aria-live="polite">{visibleProducts.length} {visibleProducts.length === 1 ? "product" : "products"}</span>
          </header>
          <label className="mb-4 flex cursor-pointer items-center gap-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3">
            <input
              type="checkbox"
              className="h-5 w-5 accent-[var(--primary-700)]"
              checked={quickStockAdd}
              onChange={(event) => setQuickStockAdd(event.target.checked)}
            />
            <span>
              <strong className="block text-sm">Quick add with 50 in stock</strong>
              <small className="text-[var(--text-2)]">Skip the stock prompt; you can edit each item’s stock later.</small>
            </span>
          </label>
          {visibleProducts.length ? <div className="vendor-catalogue-products">
            {visibleProducts.map((product) => {
              const added = addedIds.has(product.id);
              const category = categories.find((entry) => entry.id === product.category_id);
              return <article className="vendor-catalogue-product" key={product.id}>
                {product.image_url
                  ? <div className="vendor-catalogue-product-image"><Image src={product.image_url} alt="" fill sizes="(max-width: 720px) 44vw, (max-width: 1100px) 30vw, 220px" unoptimized loading="lazy" /></div>
                  : <div className="vendor-catalogue-product-image vendor-catalogue-product-image--empty" aria-label="No product image">No product image</div>}
                <div className="vendor-catalogue-product-body">
                  <p className="vendor-catalogue-product-category">{category?.name ?? selectedDepartment?.name ?? "Catalogue product"}</p>
                  <h3>{product.name}</h3>
                  {(product.brand || product.size_label) && <p className="vendor-catalogue-product-meta">{[product.brand, product.size_label].filter(Boolean).join(" · ")}</p>}
                  {product.description && <p className="vendor-catalogue-product-description">{product.description}</p>}
                  <div className="vendor-catalogue-product-footer">
                    <strong>{product.price_cents > 0 ? zar(product.price_cents) : "Price unavailable"}</strong>
                    <button type="button" className="btn btn-primary" disabled={added || Boolean(addingId) || product.price_cents < 1} onClick={() => {
                      if (quickStockAdd) {
                        void addCatalogueProduct(product, 50);
                      } else {
                        setPendingProduct(product);
                        setStockCount("");
                      }
                    }}>
                      {addingId === product.id ? "Adding…" : added ? "On your menu" : "Add item"}
                    </button>
                  </div>
                </div>
              </article>;
            })}
          </div> : <div className="vendor-catalogue-empty">
            <strong>{query ? "No matching products" : "No products in this section"}</strong>
            <p>{query ? "Try a different name, brand, size, or barcode." : "Choose another department or category to browse more products."}</p>
          </div>}
        </section>
      </div>}

    {pendingProduct && <div className="vendor-catalogue-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !addingId) setPendingProduct(null); }} onKeyDown={(event) => { if (event.key === "Escape" && !addingId) setPendingProduct(null); }}>
      <section className="vendor-catalogue-stock-dialog" role="dialog" aria-modal="true" aria-labelledby="vendor-catalogue-stock-title">
        <button className="vendor-catalogue-dialog-close" type="button" aria-label="Close" disabled={Boolean(addingId)} onClick={() => setPendingProduct(null)}>×</button>
        <p className="vendor-page-kicker">Add to your menu</p>
        <h2 id="vendor-catalogue-stock-title">{pendingProduct.name}</h2>
        <p>Enter how many units you have on hand right now. Orders will automatically reduce this count, and you can update it whenever you restock or sell in-store.</p>
        <form onSubmit={(event) => void addProduct(event)}>
          <label htmlFor="vendor-catalogue-initial-stock">Current stock</label>
          <div className="vendor-catalogue-stock-input">
            <input id="vendor-catalogue-initial-stock" className="field" type="number" min="0" max="10000" step="1" required autoFocus value={stockCount} onChange={(event) => setStockCount(event.target.value)} />
            <span>units</span>
          </div>
          <small>Enter 0 if you need to list the item now but have no stock yet.</small>
          <button className="btn btn-primary w-full" type="submit" disabled={Boolean(addingId) || stockCount === ""} aria-busy={Boolean(addingId)}>
            {addingId ? "Adding item…" : "Add item with stock"}
          </button>
        </form>
      </section>
    </div>}
  </main>;
}
