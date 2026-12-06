"use client";

import Link from "next/link";
import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import { zar } from "@/lib/money";
import { CustomerSession } from "./cart-store";

type Vendor = {
  id: string;
  slug: string;
  business_name: string;
  description: string | null;
  public_area_label: string | null;
  logo: string | null;
  cover: string | null;
  is_demo: boolean;
  category: { name: string; emoji: string | null } | null;
  products: { id: string; name: string; price_cents: number; image: string | null }[];
};

type Category = { slug: string; name: string; emoji: string | null };

export function MarketHome() {
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [category, setCategory] = useState("All");
  const [query, setQuery] = useState("");
  const [area, setArea] = useState("Lebowakgomo");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const load = async (lat?: number, lng?: number) => {
      try {
        const params = new URLSearchParams();
        if (lat !== undefined && lng !== undefined) {
          params.set("lat", String(lat));
          params.set("lng", String(lng));
          try { localStorage.setItem("freshamade-location", JSON.stringify({ lat, lng })); } catch { /* Location storage is optional. */ }
        }
        const result = await fetch(`/api/market?${params.toString()}`, { cache: "no-store" });
        if (!result.ok) throw new Error("Could not load local shops.");
        const body = await result.json() as { vendors: Vendor[]; categories?: Category[]; area?: string };
        if (active) {
          setVendors(body.vendors);
          setCategories(body.categories ?? []);
          if (body.area) setArea(body.area);
        }
      } catch {
        if (active) setVendors([]);
      } finally {
        if (active) setLoading(false);
      }
    };
    if ("geolocation" in navigator) {
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => { void load(coords.latitude, coords.longitude); },
        () => { void load(); },
        { timeout: 5000, maximumAge: 300000 },
      );
    } else {
      void load();
    }
    return () => { active = false; };
  }, []);

  const visible = useMemo(() => vendors.filter((vendor) => {
    const matchesCategory = category === "All" || vendor.category?.name === category;
    const text = `${vendor.business_name} ${vendor.description ?? ""} ${vendor.products.map((item) => item.name).join(" ")}`.toLowerCase();
    return matchesCategory && text.includes(query.toLowerCase());
  }), [category, query, vendors]);

  return (
    <><CustomerSession /><main className="mx-auto min-h-screen max-w-3xl px-4 pb-40">
      <header className="sticky top-0 z-10 -mx-4 flex h-14 items-center justify-between border-b border-[var(--line)] bg-white/95 px-4 backdrop-blur">
        <Link href="/" className="flex items-center gap-2 font-extrabold tracking-tight text-[var(--primary-900)]">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-[var(--primary-100)]">🌿</span>
          Freshamade
        </Link>
        <div className="text-sm font-semibold">📍 {area}</div>
        <Link href="/cart" className="btn btn-secondary relative min-w-12 px-3" aria-label="View cart">🛒</Link>
      </header>
      <section className="py-8 sm:py-12">
        <p className="text-sm font-bold uppercase tracking-[.15em] text-[var(--primary-700)]">Fresh from your neighbourhood</p>
        <h1 className="mt-2 max-w-2xl text-4xl font-black leading-tight sm:text-5xl">Good food, made close to home.</h1>
        <p className="mt-3 max-w-xl text-[var(--text-2)]">Discover local cooks, bakers and growers around Lebowakgomo.</p>
        <label className="mt-6 flex h-14 items-center gap-3 rounded-2xl border border-[var(--line)] bg-white px-4 shadow-sm">
          <span aria-hidden>⌕</span>
          <input className="w-full bg-transparent outline-none" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search food or local shops" aria-label="Search food or shops" />
        </label>
      </section>
      <nav className="flex gap-2 overflow-x-auto pb-5" aria-label="Food categories">
        {["All", ...categories.map((item) => item.name)].map((name) => (
          <button key={name} onClick={() => setCategory(name)} className={`shrink-0 rounded-full px-4 py-2 text-sm font-bold ${category === name ? "bg-[var(--primary-600)] text-white" : "border border-[var(--line)] bg-white"}`}>
            {name}
          </button>
        ))}
      </nav>
      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{[1, 2, 3].map((item) => <div key={item} className="skeleton h-64" />)}</div>
      ) : visible.length ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((vendor) => (
            <Link href={`/v/${vendor.slug}`} key={vendor.id} className="card overflow-hidden transition hover:-translate-y-0.5">
              <div className="relative grid h-36 place-items-center overflow-hidden bg-gradient-to-br from-[var(--primary-100)] to-[var(--accent-100)] text-6xl">
                {vendor.cover ? <Image src={vendor.cover} alt="" fill sizes="(max-width: 640px) 100vw, 33vw" unoptimized className="object-cover" /> : <span>{vendor.category?.emoji ?? "🍲"}</span>}
                {vendor.logo && <Image src={vendor.logo} alt="" width={54} height={54} unoptimized className="absolute bottom-3 left-3 h-14 w-14 rounded-full border-2 border-white bg-white object-cover shadow-md" />}
              </div>
              <div className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="text-lg font-extrabold">{vendor.business_name}</h2>
                  <span className="rounded-full bg-[var(--success-bg)] px-2 py-1 text-xs font-bold text-[var(--success)]">{vendor.is_demo ? "Open · demo" : "Open"}</span>
                </div>
                <p className="mt-1 text-sm text-[var(--text-2)]">{vendor.category?.name ?? vendor.public_area_label ?? "Local favourite"}</p>
                <div className="mt-4 flex gap-2 overflow-hidden">
                  {vendor.products.slice(0, 3).map((product) => (
                    <span key={product.id} className="min-w-0 flex-1 truncate rounded-xl bg-[var(--bg)] p-2 text-xs">
                      {product.name}<strong className="mt-1 block text-sm">{zar(product.price_cents)}</strong>
                    </span>
                  ))}
                </div>
              </div>
            </Link>
          ))}
        </div>
      ) : (
        <section className="card mx-auto max-w-xl p-8 text-center">
          <div className="text-5xl" aria-hidden>🥘</div>
          <h2 className="mt-4 text-xl font-extrabold">{query ? "No matches yet" : "Your local food spots are on their way"}</h2>
          <p className="mt-2 text-sm leading-6 text-[var(--text-2)]">
            {query ? "Try another food or shop name." : "There are no approved, open vendors in range right now. Vendor listings appear here after they are approved."}
          </p>
        </section>
      )}
      <footer className="mt-12 border-t border-[var(--line)] py-5 text-center text-xs text-[var(--muted)]">
        Freshamade · Lebowakgomo · <Link href="/privacy" className="underline">Privacy</Link>
      </footer>
    </main></>
  );
}
