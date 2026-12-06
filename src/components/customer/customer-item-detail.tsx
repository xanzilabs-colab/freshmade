"use client";

import Link from "next/link";
import Image from "next/image";
import { useState } from "react";
import { zar } from "@/lib/money";
import { useCart } from "./cart-store";

type Vendor = { id: string; slug: string; business_name: string };
type Product = {
  id: string;
  name: string;
  description: string | null;
  menu_category: string;
  price_cents: number;
  is_available: boolean;
  track_stock: boolean;
  stock_count: number | null;
  ready_now: boolean;
  images: string[];
};

export function CustomerItemDetail({ vendor, product, isOpen }: { vendor: Vendor; product: Product; isOpen: boolean }) {
  const cart = useCart();
  const [quantity, setQuantity] = useState(1);
  const soldOut = !product.is_available || (product.track_stock && (product.stock_count ?? 0) <= 0);
  const max = product.track_stock ? Math.max(1, product.stock_count ?? 1) : 50;

  function add() {
    for (let count = 0; count < quantity; count += 1) {
      cart.add({ productId: product.id, vendorId: vendor.id, vendorSlug: vendor.slug, vendorName: vendor.business_name, name: product.name, priceCents: product.price_cents });
    }
  }

  return <article className="pt-4">
    {product.images[0] ? <Image src={product.images[0]} alt={product.name} width={480} height={256} unoptimized className="h-64 w-full rounded-2xl object-cover" /> : <div className="grid h-64 place-items-center rounded-2xl bg-[var(--primary-50)] text-6xl" aria-hidden>🍲</div>}
    <h1 className="mt-5 text-2xl font-black">{product.name}</h1>
    <div className="mt-2 flex flex-wrap gap-2">
      <span className="rounded-full bg-[var(--primary-50)] px-3 py-1 text-sm font-semibold text-[var(--primary-800)]">{product.menu_category}</span>
      {product.ready_now && <span className="rounded-full bg-[var(--success-bg)] px-3 py-1 text-sm font-semibold text-[var(--success)]">Ready now</span>}
      {soldOut ? <span className="rounded-full bg-[var(--danger-bg)] px-3 py-1 text-sm font-semibold text-[var(--danger)]">Sold out</span> : product.track_stock && (product.stock_count ?? 0) <= 5 && <span className="rounded-full bg-[var(--warn-bg)] px-3 py-1 text-sm font-semibold text-[var(--warn)]">Only {product.stock_count} left</span>}
    </div>
    {product.description && <p className="mt-4 whitespace-pre-wrap leading-6 text-[var(--text-2)]">{product.description}</p>}
    <p className="mt-5 text-2xl font-extrabold">{zar(product.price_cents)}</p>
    <Link href={`/v/${vendor.slug}`} className="mt-3 block text-sm font-semibold text-[var(--primary-700)]">{vendor.business_name} · View shop</Link>
    <div className="fixed inset-x-0 z-20 mx-auto flex max-w-[480px] items-center gap-3 border-t border-[var(--line)] bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]" style={{ bottom: "calc(var(--nav-h) + var(--bar-h) + env(safe-area-inset-bottom))" }}>
      <div className="flex items-center rounded-full border border-[var(--line)]">
        <button className="h-11 w-11 rounded-full" aria-label="Remove one" disabled={quantity <= 1} onClick={() => setQuantity((value) => Math.max(1, value - 1))}>−</button>
        <span className="min-w-8 text-center font-bold">{quantity}</span>
        <button className="h-11 w-11 rounded-full" aria-label="Add one" disabled={quantity >= max || soldOut} onClick={() => setQuantity((value) => Math.min(max, value + 1))}>+</button>
      </div>
      <button className="btn btn-primary flex-1" disabled={!isOpen || soldOut} onClick={add}>
        {!isOpen ? "Shop closed" : soldOut ? "Sold out today" : `Add to cart · ${zar(product.price_cents * quantity)}`}
      </button>
    </div>
  </article>;
}
