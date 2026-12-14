"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { CustomerHeader } from "./customer-header";
import { MarketCategoryIllustration } from "@/components/category-icon";
import { MARKETPLACE_SERVICES } from "@/lib/marketplace-services";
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

const parcelSizes = ["Small parcel", "Medium parcel", "Large parcel"];

export function MarketBrowse({ initialCategory }: { initialCategory?: string }) {
  const router = useRouter();
  const [categories, setCategories] = useState<Category[]>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [selected, setSelected] = useState(initialCategory ?? "");
  const [activeService, setActiveService] = useState<string>(
    MARKETPLACE_SERVICES.find((service) => service.categorySlug === initialCategory)?.id ?? "food",
  );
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
  useEffect(() => {
    const active = MARKETPLACE_SERVICES.find((service) => service.categorySlug === selected);
    if (active) setActiveService(active.id);
  }, [selected]);
  useEffect(() => {
    const sections = Array.from(document.querySelectorAll<HTMLElement>(".cm-browse-aisle[id]"));
    if (!sections.length || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      const current = entries.filter((entry) => entry.isIntersecting)
        .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
      if (current) setActiveService(current.target.id.replace("aisle-", ""));
    }, { rootMargin: "-100px 0px -60% 0px", threshold: [0, 0.1, 0.5] });
    sections.forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, []);

  const activeCategory = categories.find((category) => category.slug === selected);
  const visible = useMemo(() => vendors.filter((vendor) => {
    if (!activeCategory) return true;
    return vendor.category?.id === activeCategory.id
      || activeCategory.categoryIds.includes(vendor.category?.id ?? "")
      || Boolean(vendor.category?.parent_id && activeCategory.categoryIds.includes(vendor.category.parent_id));
  }), [activeCategory, vendors]);

  return <div className="customer-app cm-home cm-browse-page">
    <CustomerHeader />
    <main className="cm-page cm-browse-content">
      <header className="cm-browse-heading">
        <h1>Browse</h1>
        <button className="cm-multi-search" type="button" onClick={() => router.push("/order?search=1")}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.5 4.5" /></svg>
          <span>Search everything…</span>
        </button>
      </header>
      <nav className="cm-browse-service-nav" aria-label="Browse services">
        {MARKETPLACE_SERVICES.map((service) => service.id === "parcel"
          ? <Link key={service.id} href="/parcels" className={activeService === service.id ? "is-active" : ""}>
            <MarketCategoryIllustration name={service.image} /><span>{service.label}</span>
          </Link>
          : <a key={service.id} href={`#aisle-${service.id}`} className={activeService === service.id ? "is-active" : ""}>
            <MarketCategoryIllustration name={service.image} /><span>{service.label}</span>
          </a>)}
      </nav>
      <div className="cm-browse-aisles">
        {MARKETPLACE_SERVICES.map((service) => <section key={service.id} id={`aisle-${service.id}`} className="cm-browse-aisle">
          <div className="cm-browse-title-row">
            <h2>{service.title}</h2>
            <Link href={service.id === "parcel" ? "/parcels" : `/browse?category=${service.categorySlug}`}>Open <span aria-hidden="true">→</span></Link>
          </div>
          <div className="cm-browse-category-grid">
            {service.id === "parcel"
              ? parcelSizes.map((label) => <Link key={label} href="/parcels" className="cm-browse-category-tile">
                <MarketCategoryIllustration name="Parcel" /><span>{label}</span>
              </Link>)
              : service.categorySlugs.map((slug) => {
                const category = categories.find((item) => item.slug === slug);
                if (!category) return null;
                return <button key={category.slug} type="button" aria-pressed={selected === category.slug} className={`cm-browse-category-tile${selected === category.slug ? " is-selected" : ""}`} onClick={() => {
                  setSelected(category.slug);
                  setActiveService(service.id);
                  document.getElementById("browse-stores")?.scrollIntoView({ behavior: "smooth", block: "start" });
                }}>
                  <MarketCategoryIllustration name={category.name} /><span>{category.name}</span>
                </button>;
              })}
          </div>
        </section>)}
      </div>
      <section className="cm-browse-stores" id="browse-stores">
        <div className="cm-browse-title-row"><h2>{activeCategory?.name ?? "Local stores"}</h2><button type="button" onClick={() => setSelected("")}>All shops</button></div>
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
