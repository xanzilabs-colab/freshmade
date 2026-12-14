"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { CustomerHeader } from "./customer-header";
import { MarketCategoryIllustration } from "@/components/category-icon";
import { zar } from "@/lib/money";

type Category = { id: string; slug: string; name: string; categoryIds: string[] };
type Product = { id: string; name: string; price_cents: number; image: string | null };
type Vendor = {
  id: string;
  slug: string;
  business_name: string;
  public_area_label: string | null;
  cover: string | null;
  is_open: boolean;
  category: { id: string; name: string; parent_id: string | null } | null;
  products: Product[];
};

const services = [
  { slug: "food", name: "Food", detail: "Meals, kotas & wings" },
  { slug: "spaza", name: "Spaza & groceries", detail: "Everyday essentials" },
  { slug: "alcohol", name: "Alcohol", detail: "Local liquor stores" },
  { slug: "hubbly", name: "Hubbly", detail: "Devices & accessories" },
  { slug: "livestock", name: "Live stock", detail: "Local livestock vendors" },
  { slug: "desserts", name: "Treats & drinks", detail: "Desserts, drinks & snacks" },
];

export function MarketBrowse({ initialCategory }: { initialCategory?: string }) {
  const [categories, setCategories] = useState<Category[]>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [selected, setSelected] = useState(initialCategory ?? "");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void fetch("/api/market", { cache: "no-store" }).then(async (response) => {
      const body = await response.json() as { categories?: Category[]; vendors?: Vendor[]; error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not load local shops.");
      if (active) {
        setCategories(body.categories ?? []);
        setVendors(body.vendors ?? []);
        setError("");
      }
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : "Could not load local shops.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);
  useEffect(() => setSelected(initialCategory ?? ""), [initialCategory]);

  const activeCategory = categories.find((category) => category.slug === selected);
  const visible = useMemo(() => vendors.filter((vendor) => {
    if (!activeCategory) return true;
    return vendor.category?.id === activeCategory.id
      || activeCategory.categoryIds.includes(vendor.category?.id ?? "")
      || Boolean(vendor.category?.parent_id && activeCategory.categoryIds.includes(vendor.category.parent_id));
  }), [activeCategory, vendors]);

  return <div className="customer-app cm-home cm-browse-page">
    <CustomerHeader />
    <main className="cm-page">
      <header className="cm-browse-heading">
        <p className="cm-orders-eyebrow">YOUR LOCAL MARKETPLACE</p>
        <h1>Browse</h1>
        <p>Find food, shops and services near you.</p>
      </header>
      <section className="cm-browse-services" aria-label="Marketplace services">
        {services.map((service) => <Link key={service.slug} href={`/browse?category=${service.slug}`} className={selected === service.slug ? "is-selected" : ""}>
          <span className="cm-browse-service-icon"><MarketCategoryIllustration name={service.name} /></span>
          <strong>{service.name}</strong><small>{service.detail}</small>
        </Link>)}
        <Link href="/parcels" className="cm-browse-parcel">
          <span className="cm-browse-service-icon" aria-hidden="true">📦</span>
          <strong>Send a parcel</strong><small>Book local delivery</small>
        </Link>
      </section>
      <section className="cm-browse-catalog">
        <div className="cm-browse-title-row"><h2>Shop by category</h2><button type="button" onClick={() => setSelected("")}>All shops</button></div>
        <div className="cm-browse-category-list">
          {categories.map((category) => <button key={category.slug} type="button" aria-pressed={selected === category.slug} className={selected === category.slug ? "is-selected" : ""} onClick={() => setSelected(selected === category.slug ? "" : category.slug)}>
            <MarketCategoryIllustration name={category.name} />
            <span>{category.name}</span>
          </button>)}
        </div>
      </section>
      <section className="cm-browse-stores">
        <div className="cm-browse-title-row"><h2>{activeCategory?.name ?? "Local stores"}</h2><span>{visible.length}</span></div>
        {loading ? <p role="status">Loading shops…</p> : error ? <p role="alert">{error}</p> : visible.length ? <div className="cm-browse-store-grid">
          {visible.map((vendor) => <Link href={`/v/${vendor.slug}`} key={vendor.id} className="cm-browse-store-card">
            <span className="cm-browse-store-cover">
              {vendor.cover ? <Image src={vendor.cover} alt="" fill sizes="(max-width: 640px) 45vw, 240px" unoptimized /> : <MarketCategoryIllustration name={vendor.category?.name ?? "Food"} />}
              <i className={vendor.is_open ? "is-open" : ""}>{vendor.is_open ? "Open" : "Closed"}</i>
            </span>
            <strong>{vendor.business_name}</strong>
            <small>{vendor.category?.name ?? "Local shop"} · {vendor.public_area_label ?? "Lebowakgomo"}</small>
            {vendor.products[0] && <small>{vendor.products[0].name} · {zar(vendor.products[0].price_cents)}</small>}
          </Link>)}
        </div> : <div className="cm-browse-empty"><h3>No shops in this category yet</h3><p>Choose another category or check back as more local businesses join.</p></div>}
      </section>
    </main>
  </div>;
}
