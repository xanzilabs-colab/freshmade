"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { CustomerHeader } from "./customer-header";
import { CustomerFooter } from "./customer-footer";
import { useCart } from "./cart-store";
import { zar } from "@/lib/money";

type ShopProduct = {
  id: string;
  name: string;
  brand: string | null;
  sizeLabel: string | null;
  priceCents: number;
  image: string | null;
  departmentName: string | null;
  categoryName: string | null;
  combinedStock: number;
  partnerCount: number;
  vendorId: string;
  vendorSlug: string;
  vendorName: string;
  menuProductId: string;
};

const CATEGORY_TABS = ["All items", "Groceries", "Drinks", "Liquor (18+)", "Hubbly", "Gardens and local market", "Live chickens"];

function matchesCategory(product: ShopProduct, category: string) {
  if (category === "All items") return true;
  const department = `${product.departmentName ?? ""} ${product.categoryName ?? ""}`.toLowerCase();
  if (category === "Groceries") return /bakery|pantry|fresh produce|grocer|household|personal care|snack|maize|meat|dairy|frozen/.test(department);
  if (category === "Drinks") return /beverage|drink|juice|cordial|water|coffee|tea/.test(department);
  if (category === "Liquor (18+)") return /liquor|beer|wine|spirits|alcohol|cider/.test(department);
  if (category === "Hubbly") return /hubbly|shisha|hookah/.test(department);
  if (category === "Gardens and local market") return /fresh produce|garden|plant/.test(department);
  if (category === "Live chickens") return /live poultry|chicken|poultry/.test(department);
  return false;
}

export function ShopCataloguePage() {
  const cart = useCart();
  const [products, setProducts] = useState<ShopProduct[]>([]);
  const [category, setCategory] = useState("All items");
  const [query, setQuery] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    let active = true;
    void fetch("/api/shop/catalogue", { cache: "no-store" })
      .then(async (response) => {
        const body = await response.json() as { products?: ShopProduct[] };
        if (!response.ok) throw new Error("Could not load shop products. Please try again.");
        if (active) setProducts(Array.isArray(body.products) ? body.products : []);
      })
      .catch((reason: unknown) => {
        if (active) {
          setProducts([]);
          setLoadError(reason instanceof Error ? reason.message : "Could not load shop products. Please try again.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  const filtered = useMemo(() => products.filter((product) =>
    matchesCategory(product, category)
    && `${product.name} ${product.brand ?? ""} ${product.departmentName ?? ""} ${product.categoryName ?? ""}`
      .toLowerCase().includes(submittedQuery.trim().toLowerCase())
    && product.combinedStock > 0,
  ), [category, products, submittedQuery]);

  const addProduct = (product: ShopProduct) => {
    cart.add({
      productId: product.menuProductId,
      vendorId: product.vendorId,
      vendorSlug: product.vendorSlug,
      vendorName: product.vendorName,
      name: product.name,
      priceCents: product.priceCents,
      qty: 1,
      image: product.image,
      optionIds: [],
      optionSnapshot: [],
    });
  };

  const quantityFor = (product: ShopProduct) => cart.lines
    .filter((line) => line.productId === product.menuProductId)
    .reduce((sum, line) => sum + line.qty, 0);

  const setQuantity = (product: ShopProduct, quantity: number) => {
    const line = cart.lines.find((item) => item.productId === product.menuProductId);
    if (!line) {
      if (quantity > 0) addProduct(product);
      return;
    }
    cart.setQty(line.lineKey, quantity);
  };

  return <div className="customer-app cm-shop-catalogue">
    <CustomerHeader locationLabel="Set your location" />
    <main className="cm-page cm-shop-catalogue-page">
      <h1>Shop</h1>
      <p className="cm-shop-catalogue-lede">Everyday groceries and drinks, delivered.</p>
      <form className="cm-shop-catalogue-search" onSubmit={(event) => { event.preventDefault(); setSubmittedQuery(query); }}>
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search shop products" aria-label="Search shop products" />
        <button type="submit" aria-label="Search shop products">Search</button>
      </form>
      <nav className="cm-shop-catalogue-categories" aria-label="Shop categories">
        {CATEGORY_TABS.map((tab) => <button key={tab} type="button" className={category === tab ? "is-active" : ""} aria-pressed={category === tab} onClick={() => setCategory(tab)}>{tab}</button>)}
      </nav>
      <section className="cm-shop-entry-cards" aria-label="Shopping tools">
        <Link href="/shop-lists/new?kind=shopping"><strong>Shopping list</strong><small>Build a list and shop it</small></Link>
        <Link href="/shop-lists/new?kind=stokvel"><strong>Stokvel</strong><small>Shop together</small></Link>
        <Link href="/shop-lists/new?kind=errands"><strong>Errands</strong><small>Items outside the catalogue</small></Link>
      </section>
      {loading ? <p className="cm-shop-catalogue-status">Loading shop products…</p> : loadError ? <p className="cm-shop-catalogue-status" role="alert">{loadError}</p> : filtered.length === 0 ? <section className="cm-section cm-shop-items-section">
        <div className="cm-section-heading"><h2>{category}</h2></div>
        <p className="cm-shop-catalogue-status">No shop products available for this category yet.</p>
      </section> : <section className="cm-section cm-shop-items-section">
        <div className="cm-section-heading">
          <h2>{category === "All items" ? "All items" : category}</h2>
          <span>{filtered.length} {filtered.length === 1 ? "item" : "items"}</span>
        </div>
        <div className="cm-shop-catalogue-grid">
        {filtered.map((product) => {
          const quantity = quantityFor(product);
          const stock = product.combinedStock;
          return <article className="cm-shop-product-card" key={product.id}>
            <div className="cm-shop-product-image">
              {product.image ? <Image src={product.image} alt={product.name} fill sizes="(max-width: 639px) 42vw, 220px" unoptimized /> : <span aria-hidden="true">+</span>}
              {quantity > 0
                ? <div className="cm-shop-product-stepper">
                  <button type="button" aria-label={`Remove one ${product.name}`} onClick={() => setQuantity(product, quantity - 1)}>−</button>
                  <span>{quantity}</span>
                  <button type="button" aria-label={`Add one ${product.name}`} onClick={() => setQuantity(product, quantity + 1)}>+</button>
                </div>
                : <button type="button" className="cm-shop-product-add" aria-label={`Add ${product.name}`} onClick={() => addProduct(product)}>+</button>}
            </div>
            <strong>{product.name}</strong>
            <small>{product.sizeLabel ?? "Standard"}</small>
            <b>{zar(product.priceCents)}</b>
            {stock > 10
              ? <span className="cm-shop-product-stock">{stock} in stock nearby</span>
              : <span className="cm-shop-product-stock">Only {stock} left</span>}
            <small className="cm-shop-product-availability">Available from {product.partnerCount} nearby partners</small>
          </article>;
        })}
        </div>
      </section>}
    </main>
    <CustomerFooter />
  </div>;
}
