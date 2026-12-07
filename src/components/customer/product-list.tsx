"use client";

import Image from "next/image";
import Link from "next/link";
import { zar } from "@/lib/money";
import { groupByMenuCategory } from "@/lib/menu-categories";
import { useCart } from "./cart-store";
import { PromotionTag } from "./promotion-tag";

type Product = {
  id: string;
  name: string;
  description: string | null;
  menu_category: string;
  price_cents: number;
  ready_now: boolean;
  is_available: boolean;
  track_stock: boolean;
  stock_count: number | null;
  image: string | null;
  promotionLabel: string | null;
};

export function ProductList({ vendor, products, isOpen }: { vendor: { id: string; slug: string; business_name: string }; products: Product[]; isOpen: boolean }) {
  const cart = useCart();
  const groups = groupByMenuCategory(products);
  const quantity = cart.lines.reduce((sum, line) => sum + line.qty, 0);
  const unavailable = (product: Product) => !product.is_available || (product.track_stock && (product.stock_count ?? 0) <= 0);

  return <div className="cm-menu">
    {products.length ? <>
      <nav className="cm-menu-tabs" aria-label="Menu sections">
        {groups.map((group, index) => <a key={group.category} className={index === 0 ? "is-active" : ""} href={`#menu-section-${index}`}>{group.category}</a>)}
      </nav>
      <div className="cm-menu-sections">{groups.map((group, index) => <section key={group.category} id={`menu-section-${index}`} className="cm-menu-section">
        <div className="cm-section-heading"><h2>{group.category}</h2><span>{group.products.length} items</span></div>
        <div className="cm-product-grid">{group.products.map((product) => {
          const soldOut = unavailable(product);
          return <article className="cm-product-row" key={product.id}>
            <Link className="cm-product-copy" href={`/v/${vendor.slug}/i/${product.id}`}>
              <span className="cm-product-name">{product.name}</span>
              <span className="cm-product-price">{zar(product.price_cents)}</span>
              {product.description && <span className="cm-product-description">{product.description}</span>}
              <span className="cm-product-tags">
                {product.promotionLabel && <PromotionTag label={product.promotionLabel} />}
                {product.ready_now && <span className="cm-status-tag">Ready now</span>}
                {soldOut
                  ? <span className="cm-status-tag cm-status-tag--danger">Sold out</span>
                  : product.track_stock && product.stock_count !== null && product.stock_count <= 5 && <span className="cm-status-tag cm-status-tag--warning">Only {product.stock_count} left</span>}
              </span>
            </Link>
            <Link className="cm-product-image" href={`/v/${vendor.slug}/i/${product.id}`} aria-label={`View ${product.name}`}>
              {product.image ? <Image src={product.image} alt="" fill sizes="112px" unoptimized /> : <span aria-hidden>🍲</span>}
            </Link>
            <button type="button" className="cm-add-button" disabled={!isOpen || soldOut} aria-label={`Add ${product.name} to cart`} onClick={() => cart.add({
              productId: product.id,
              vendorId: vendor.id,
              vendorSlug: vendor.slug,
              vendorName: vendor.business_name,
              name: product.name,
              priceCents: product.price_cents,
              image: product.image,
            })}>+</button>
          </article>;
        })}</div>
      </section>)}</div>
    </> : <p className="cm-empty-inline">This shop has no menu items right now.</p>}
    {quantity > 0 && <Link href="/cart" className="cm-floating-cart"><span className="cm-floating-cart-count">{quantity}</span><span>View cart</span><strong>{zar(cart.lines.reduce((sum, line) => sum + line.qty * line.priceCents, 0))}</strong></Link>}
  </div>;
}
