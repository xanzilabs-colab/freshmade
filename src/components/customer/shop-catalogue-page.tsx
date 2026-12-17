"use client";

import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import { useCart } from "./cart-store";
import { zar } from "@/lib/money";
import { matchesShopCatalogueCategory } from "@/lib/shop-catalogue-category";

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
  selectedVendorStock: number;
  partnerCount: number;
  availableNow: boolean;
  scheduledReleaseAt: string | null;
  estimatedDeliveryAt: string | null;
  vendorId: string;
  vendorSlug: string;
  vendorName: string;
  menuProductId: string;
};

function scheduleTime(value: string) {
  return new Intl.DateTimeFormat("en-ZA", {
    timeZone: "Africa/Johannesburg",
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

export function ShopCataloguePage({
  selectedCategory,
  searchQuery,
}: {
  selectedCategory: string;
  searchQuery: string;
}) {
  const cart = useCart();
  const [products, setProducts] = useState<ShopProduct[]>([]);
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
    matchesShopCatalogueCategory(product, selectedCategory)
    && `${product.name} ${product.brand ?? ""} ${product.departmentName ?? ""} ${product.categoryName ?? ""}`
      .toLowerCase().includes(searchQuery.trim().toLowerCase())
    && product.combinedStock > 0,
  ), [products, searchQuery, selectedCategory]);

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
      department: "shop",
      scheduleWhenClosed: !product.availableNow,
      scheduledReleaseAt: product.scheduledReleaseAt,
      estimatedDeliveryAt: product.estimatedDeliveryAt,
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
    cart.setQty(line.lineKey, Math.min(quantity, product.selectedVendorStock));
  };

  return <div className="cm-shop-catalogue-content">
      {loading ? <p className="cm-shop-catalogue-status">Loading shop products…</p> : loadError ? <p className="cm-shop-catalogue-status" role="alert">{loadError}</p> : filtered.length === 0 ? <section className="cm-section cm-shop-items-section">
        <div className="cm-section-heading"><h2>All items</h2></div>
        <p className="cm-shop-catalogue-status">No shop products available for this category yet.</p>
      </section> : <section className="cm-section cm-shop-items-section">
        <div className="cm-section-heading">
          <h2>All items</h2>
          <span>{filtered.length} {filtered.length === 1 ? "item" : "items"}</span>
        </div>
        <div className="cm-shop-catalogue-grid">
        {filtered.map((product) => {
          const quantity = quantityFor(product);
          const stock = product.combinedStock;
          const canSchedule = Boolean(product.scheduledReleaseAt && product.estimatedDeliveryAt);
          const maxVendorQuantity = Math.min(50, product.selectedVendorStock);
          return <article className="cm-shop-product-card" key={product.id}>
            <div className="cm-shop-product-image">
              {product.image ? <Image src={product.image} alt={product.name} fill sizes="(max-width: 639px) 42vw, 220px" unoptimized /> : <span aria-hidden="true">+</span>}
              {quantity > 0
                ? <div className="cm-shop-product-stepper">
                  <button type="button" aria-label={`Remove one ${product.name}`} onClick={() => setQuantity(product, quantity - 1)}>−</button>
                  <span>{quantity}</span>
                  <button type="button" aria-label={`Add one ${product.name}`} disabled={quantity >= maxVendorQuantity} onClick={() => setQuantity(product, quantity + 1)}>+</button>
                </div>
                : <button type="button" className="cm-shop-product-add" aria-label={product.availableNow ? `Add ${product.name}` : `Schedule ${product.name}`} disabled={!product.availableNow && !canSchedule} onClick={() => addProduct(product)}>+</button>}
            </div>
            <strong>{product.name}</strong>
            <small>{product.sizeLabel ?? "Standard"}</small>
            <b>{zar(product.priceCents)}</b>
            {stock > 10
              ? <span className="cm-shop-product-stock">{stock} in stock nearby</span>
              : <span className="cm-shop-product-stock">Only {stock} left</span>}
            <small className="cm-shop-product-availability">{product.availableNow
              ? `Available from ${product.partnerCount} nearby partners`
              : canSchedule
                ? `Shop closed · Schedule delivery from ${scheduleTime(product.estimatedDeliveryAt!)}`
                : "Shop closed · Scheduling is unavailable"}</small>
          </article>;
        })}
        </div>
      </section>}
  </div>;
}
