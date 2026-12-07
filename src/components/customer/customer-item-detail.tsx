"use client";

import Link from "next/link";
import Image from "next/image";
import { useState } from "react";
import { zar } from "@/lib/money";
import { useCart } from "./cart-store";
import { PromotionTag } from "./promotion-tag";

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
  promotionLabel?: string | null;
};

export function CustomerItemDetail({ vendor, product, isOpen }: { vendor: Vendor; product: Product; isOpen: boolean }) {
  const cart = useCart();
  const [quantity, setQuantity] = useState(1);
  const soldOut = !product.is_available || (product.track_stock && (product.stock_count ?? 0) <= 0);
  const max = product.track_stock ? Math.max(1, product.stock_count ?? 1) : 50;

  function add() {
    for (let count = 0; count < quantity; count += 1) {
      cart.add({ productId: product.id, vendorId: vendor.id, vendorSlug: vendor.slug, vendorName: vendor.business_name, name: product.name, priceCents: product.price_cents, image: product.images[0] ?? null });
    }
  }

  return <article className="cm-item-detail">
    <div className="cm-item-hero">
      {product.images[0]
        ? <Image src={product.images[0]} alt={product.name} fill sizes="(max-width: 720px) 100vw, 560px" unoptimized />
        : <span aria-hidden>🍲</span>}
    </div>
    <div className="cm-item-content">
      <p className="cm-eyebrow">{product.menu_category}</p>
      <h1>{product.name}</h1>
      <div className="cm-product-tags">
        {product.promotionLabel && <PromotionTag label={product.promotionLabel} />}
        {product.ready_now && <span className="cm-status-tag">Ready now</span>}
        {soldOut ? <span className="cm-status-tag cm-status-tag--danger">Sold out</span> : product.track_stock && (product.stock_count ?? 0) <= 5 && <span className="cm-status-tag cm-status-tag--warning">Only {product.stock_count} left</span>}
      </div>
      <p className="cm-item-price">{zar(product.price_cents)}</p>
      {product.description && <p className="cm-item-description">{product.description}</p>}
      <Link href={`/v/${vendor.slug}`} className="cm-item-vendor">From {vendor.business_name} <span aria-hidden>→</span></Link>
    </div>
    <div className="cm-item-add-bar">
      <div className="cm-quantity">
        <button type="button" aria-label="Remove one" disabled={quantity <= 1} onClick={() => setQuantity((value) => Math.max(1, value - 1))}>−</button>
        <span>{quantity}</span>
        <button type="button" aria-label="Add one" disabled={quantity >= max || soldOut} onClick={() => setQuantity((value) => Math.min(max, value + 1))}>+</button>
      </div>
      <button className="cm-button" disabled={!isOpen || soldOut} onClick={add}>
        {!isOpen ? "Shop closed" : soldOut ? "Sold out today" : `Add to cart · ${zar(product.price_cents * quantity)}`}
      </button>
    </div>
  </article>;
}
