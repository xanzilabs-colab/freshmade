"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { zar } from "@/lib/money";
import { displayProductName } from "@/lib/product-display";
import { Loader } from "@/components/ui/loader";
import { clearClientReadCache } from "@/lib/client-read-cache";
import { shopCatalogueDepartmentLabel } from "@/lib/shop-catalogue-labels";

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
  departmentCounts: Record<string, number>;
  products: CatalogueProduct[];
  page: number;
  pageSize: number;
  totalProducts: number;
  hasMore: boolean;
  addedCatalogueProductIds: string[];
};

export function VendorMenuCatalogue() {
  const [catalogue, setCatalogue] = useState<Catalogue | null>(null);
  const [departmentId, setDepartmentId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [subcategoryId, setSubcategoryId] = useState("");
  const [search, setSearch] = useState("");
  const [addingIds, setAddingIds] = useState<Set<string>>(() => new Set());
  const [addedIds, setAddedIds] = useState<Set<string>>(() => new Set());
  const [quickStockAdd, setQuickStockAdd] = useState(true);
  const [pendingProduct, setPendingProduct] = useState<CatalogueProduct | null>(null);
  const [stockCount, setStockCount] = useState("");
  const [loading, setLoading] = useState(true);
  const [productsLoading, setProductsLoading] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(24);
  const [totalProducts, setTotalProducts] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [products, setProducts] = useState<CatalogueProduct[]>([]);
  const [departmentCounts, setDepartmentCounts] = useState<Record<string, number>>({});

  useEffect(() => {
    let active = true;
    void fetch("/api/vendor/menu/catalogue?page=0&pageSize=24", { cache: "no-store" }).then(async (response) => {
      const body = await response.json() as Catalogue & { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not load the shop catalogue.");
      if (active) {
        setCatalogue(body);
        setDepartmentId(body.departments[0]?.id ?? "");
        setAddedIds(new Set(body.addedCatalogueProductIds));
        setProducts(body.products);
        setPage(body.page);
        setPageSize(body.pageSize);
        setTotalProducts(body.totalProducts);
        setHasMore(body.hasMore);
        setDepartmentCounts(body.departmentCounts);
      }
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : "Could not load the shop catalogue.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!catalogue) return;
    let active = true;
    const timer = window.setTimeout(() => {
      setProductsLoading(true);
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
      });
      if (departmentId) params.set("departmentId", departmentId);
      if (categoryId) params.set("categoryId", categoryId);
      if (subcategoryId) params.set("subcategoryId", subcategoryId);
      if (search.trim()) params.set("search", search.trim());
      void fetch(`/api/vendor/menu/catalogue?${params.toString()}`, { cache: "no-store" })
        .then(async (response) => {
          const body = await response.json() as Catalogue & { error?: string };
          if (!response.ok) throw new Error(body.error ?? "Could not load catalogue products.");
          if (!active) return;
          setProducts(body.products);
          setPage(body.page);
          setPageSize(body.pageSize);
          setTotalProducts(body.totalProducts);
          setHasMore(body.hasMore);
          setDepartmentCounts(body.departmentCounts);
          setError("");
        })
        .catch((reason: unknown) => {
          if (active) setError(reason instanceof Error ? reason.message : "Could not load catalogue products.");
        })
        .finally(() => {
          if (active) setProductsLoading(false);
        });
    }, search ? 300 : 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [catalogue, page, pageSize, departmentId, categoryId, subcategoryId, search]);

  const departments = catalogue?.departments ?? [];
  const categories = catalogue?.categories ?? [];
  const subcategories = catalogue?.subcategories ?? [];
  const visibleProducts = products;
  const visibleCategories = categories.filter((category) => category.department_id === departmentId);
  const query = search.trim().toLocaleLowerCase();
  const totalPages = Math.ceil(totalProducts / pageSize);

  async function addCatalogueProduct(product: CatalogueProduct, count: number) {
    if (addingIds.has(product.id)) return;
    setAddingIds((current) => new Set(current).add(product.id));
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
      setMessage(`${displayProductName(product.name)} added with ${count} in stock.`);
      setPendingProduct(null);
      setStockCount("");
      clearClientReadCache();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not add this catalogue item.");
    } finally {
      setAddingIds((current) => {
        const next = new Set(current);
        next.delete(product.id);
        return next;
      });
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
      <div><strong>{totalProducts}</strong><span>Products available</span></div>
      <div><strong>{addedCount}</strong><span>Added to your menu</span></div>
    </div>
    {error && <p className="mb-4 rounded-xl bg-[var(--danger-bg)] p-3 text-sm text-[var(--danger)]" role="alert">{error}</p>}
    {message && <p className="mb-4 rounded-xl bg-[var(--success-bg)] p-3 text-sm text-[var(--success)]" role="status">{message}</p>}
    {loading ? <div className="card p-5"><Loader size={48} label="Loading catalogue…" className="fm-loader--block" /></div> : departments.length === 0
      ? <p className="card p-5 text-sm text-[var(--text-2)]">No active catalogue departments are available yet.</p>
      : <div className="vendor-catalogue-layout">
        <aside className="vendor-catalogue-filters" aria-label="Catalogue filters">
          <label className="vendor-catalogue-search">Search products
            <input className="field" aria-label="Search catalogue products" value={search} onChange={(event) => {
              setSearch(event.target.value);
              setPage(0);
            }} placeholder="Name, brand, size, or barcode" />
          </label>
          {search && <button type="button" className="vendor-catalogue-clear" onClick={() => {
            setSearch("");
            setPage(0);
          }}>Clear search</button>}
          {!query && <>
            <label className="vendor-catalogue-filter-section">Department
              <select className="field mt-1" aria-label="Catalogue department" value={departmentId} onChange={(event) => {
                setDepartmentId(event.target.value);
                setCategoryId("");
                setSubcategoryId("");
                setPage(0);
              }}>
                <option value="">All departments</option>
                {departments.map((department) => <option key={department.id} value={department.id}>
                  {shopCatalogueDepartmentLabel(department.name)} ({departmentCounts[department.id] ?? 0})
                </option>)}
              </select>
            </label>
            <label className="vendor-catalogue-filter-section">Category
              <select className="field mt-1" aria-label="Catalogue category" disabled={!departmentId} value={categoryId} onChange={(event) => {
                setCategoryId(event.target.value);
                setSubcategoryId("");
                setPage(0);
              }}>
                <option value="">All categories</option>
                {visibleCategories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
              </select>
            </label>
            <label className="vendor-catalogue-filter-section">Subcategory
              <select className="field mt-1" aria-label="Catalogue subcategory" disabled={!categoryId} value={subcategoryId} onChange={(event) => {
                setSubcategoryId(event.target.value);
                setPage(0);
              }}>
                <option value="">All subcategories</option>
                {subcategories.filter((item) => item.category_id === categoryId).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
          </>}
        </aside>

        <section className="vendor-catalogue-results" aria-label="Catalogue products">
          <header className="vendor-catalogue-results-heading">
            <div>
              <p className="vendor-page-kicker">{query ? "Search results" : selectedDepartment ? shopCatalogueDepartmentLabel(selectedDepartment.name) : "All departments"}</p>
              <h2>{selectedCategory?.name ?? (query ? "Matching products" : "Choose products")}</h2>
            </div>
            <span aria-live="polite">{totalProducts} {totalProducts === 1 ? "product" : "products"}</span>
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
          {productsLoading ? <div className="card p-5"><Loader size={48} label="Loading products…" className="fm-loader--block" /></div>
            : visibleProducts.length ? <div className="vendor-catalogue-products">
            {visibleProducts.map((product) => {
              const added = addedIds.has(product.id);
              const department = departments.find((entry) => entry.id === product.department_id);
              const category = categories.find((entry) => entry.id === product.category_id);
              const subcategory = subcategories.find((entry) => entry.id === product.subcategory_id);
              return <article className="vendor-catalogue-product" key={product.id}>
                {product.image_url
                  ? <div className="vendor-catalogue-product-image"><Image src={product.image_url} alt="" fill sizes="(max-width: 720px) 44vw, (max-width: 1100px) 30vw, 220px" unoptimized loading="lazy" /></div>
                  : <div className="vendor-catalogue-product-image vendor-catalogue-product-image--empty" aria-label="No product image">No product image</div>}
                <div className="vendor-catalogue-product-body">
                  <p className="vendor-catalogue-product-category">{[department ? shopCatalogueDepartmentLabel(department.name) : selectedDepartment ? shopCatalogueDepartmentLabel(selectedDepartment.name) : null, category?.name, subcategory?.name].filter(Boolean).join(" / ") || "Catalogue product"}</p>
                  <h3>{displayProductName(product.name)}</h3>
                  {(product.brand || product.size_label) && <p className="vendor-catalogue-product-meta">{[product.brand, product.size_label].filter(Boolean).join(" · ")}</p>}
                  {product.description && <p className="vendor-catalogue-product-description">{product.description}</p>}
                  <div className="vendor-catalogue-product-footer">
                    <strong>{product.price_cents > 0 ? zar(product.price_cents) : "Price unavailable"}</strong>
                    <button type="button" className="btn btn-primary" disabled={added || addingIds.has(product.id) || product.price_cents < 1} onClick={() => {
                      if (quickStockAdd) {
                        void addCatalogueProduct(product, 50);
                      } else {
                        setPendingProduct(product);
                        setStockCount("");
                      }
                    }}>
                      {addingIds.has(product.id) ? "Adding…" : added ? "On your menu" : "Add item"}
                    </button>
                  </div>
                </div>
              </article>;
            })}
          </div> : <div className="vendor-catalogue-empty">
            <strong>{query ? "No matching products" : "No products in this section"}</strong>
            <p>{query ? "Try a different name, brand, size, or barcode." : "Choose another department or category to browse more products."}</p>
          </div>}
          {totalPages > 1 && <nav className="vendor-catalogue-pagination" aria-label="Catalogue pages">
            <button type="button" className="btn btn-secondary" disabled={page === 0 || productsLoading} onClick={() => setPage((current) => Math.max(0, current - 1))}>Previous</button>
            <span>Page {page + 1} of {totalPages}</span>
            <button type="button" className="btn btn-secondary" disabled={!hasMore || productsLoading} onClick={() => setPage((current) => current + 1)}>Next</button>
          </nav>}
        </section>
      </div>}

    {pendingProduct && <div className="vendor-catalogue-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !addingIds.has(pendingProduct.id)) setPendingProduct(null); }} onKeyDown={(event) => { if (event.key === "Escape" && !addingIds.has(pendingProduct.id)) setPendingProduct(null); }}>
      <section className="vendor-catalogue-stock-dialog" role="dialog" aria-modal="true" aria-labelledby="vendor-catalogue-stock-title">
        <button className="vendor-catalogue-dialog-close" type="button" aria-label="Close" disabled={addingIds.has(pendingProduct.id)} onClick={() => setPendingProduct(null)}>×</button>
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
          <button className="btn btn-primary w-full" type="submit" disabled={addingIds.has(pendingProduct.id) || stockCount === ""} aria-busy={addingIds.has(pendingProduct.id)}>
            {addingIds.has(pendingProduct.id) ? "Adding item…" : "Add item with stock"}
          </button>
        </form>
      </section>
    </div>}
  </main>;
}
