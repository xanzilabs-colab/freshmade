"use client";

import Link from "next/link";
import Image from "next/image";
import { zar } from "@/lib/money";
import { useCart } from "./cart-store";
import { groupByMenuCategory } from "@/lib/menu-categories";

type Product = { id: string; name: string; description: string | null; menu_category: string; price_cents: number; ready_now: boolean; is_available: boolean; track_stock: boolean; stock_count: number | null; image: string | null };
export function ProductList({ vendor, products, isOpen }: { vendor: { id: string; slug: string; business_name: string }; products: Product[]; isOpen: boolean }) {
  const cart = useCart();
  const groups = groupByMenuCategory(products);
  return (
    <>
      {products.length ? <div className="space-y-8">{groups.map((group) => <section key={group.category}>
        <h2 className="mb-3 border-b border-[var(--line)] pb-2 text-xl font-extrabold">{group.category}</h2>
        <div className="grid gap-3 sm:grid-cols-2">{group.products.map((product) => (
          <article className="card p-4" key={product.id}>
            <div className="flex items-start justify-between gap-3"><div><Link href={`/v/${vendor.slug}/i/${product.id}`} className="font-bold">{product.name}</Link><p className="mt-1 text-sm text-[var(--text-2)]">{product.description}</p></div>{product.image && <Link href={`/v/${vendor.slug}/i/${product.id}`}><Image src={product.image} alt="" width={80} height={80} unoptimized className="h-20 w-20 rounded-xl object-cover" /></Link>}<strong className="whitespace-nowrap">{zar(product.price_cents)}</strong></div>
            {product.ready_now && <span className="mt-3 inline-block rounded-full bg-[var(--success-bg)] px-3 py-1 text-xs font-bold text-[var(--success)]">Ready now</span>}
            {!product.is_available || (product.track_stock && (product.stock_count ?? 0) <= 0) ? <p className="mt-2 text-sm font-semibold text-[var(--danger)]">Sold out</p> : product.track_stock && product.stock_count !== null && product.stock_count <= 5 && <p className="mt-2 text-sm text-[var(--accent-600)]">Only {product.stock_count} left</p>}
            <button className="btn btn-primary mt-4 w-full" disabled={!isOpen || !product.is_available || (product.track_stock && (product.stock_count ?? 0) <= 0)} onClick={() => cart.add({ productId: product.id, vendorId: vendor.id, vendorSlug: vendor.slug, vendorName: vendor.business_name, name: product.name, priceCents: product.price_cents })}>
              {!isOpen ? "Closed now" : !product.is_available || (product.track_stock && (product.stock_count ?? 0) <= 0) ? "Sold out" : "Add to cart"}
            </button>
          </article>
        ))}</div>
      </section>)}</div> : <p className="card p-6 text-center text-[var(--text-2)]">This shop has no available items right now.</p>}
      <Link href="/cart" className="btn btn-primary fixed inset-x-4 z-20 mx-auto max-w-lg shadow-lg" style={{ bottom: "calc(var(--nav-h) + var(--bar-h) + env(safe-area-inset-bottom) + 1rem)" }}>View cart · {cart.lines.reduce((sum, line) => sum + line.qty, 0)} items</Link>
    </>
  );
}
