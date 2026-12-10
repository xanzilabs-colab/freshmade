"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { zar } from "@/lib/money";
import { groupByMenuCategory } from "@/lib/menu-categories";
import { useCart } from "./cart-store";
import { PromotionTag } from "./promotion-tag";
import { HighVolumeNotice } from "./high-volume-notice";

type Product = {
  id: string;
  name: string;
  description: string | null;
  menu_category: string;
  price_cents: number;
  ready_now: boolean;
  prep_minutes: number;
  available_for_delivery: boolean;
  available_for_collection: boolean;
  is_available: boolean;
  track_stock: boolean;
  stock_count: number | null;
  image: string | null;
  promotionLabel: string | null;
};

export function ProductList({ products, isOpen, highVolume }: { products: Product[]; isOpen: boolean; highVolume: boolean }) {
  const cart = useCart();
  const groups = groupByMenuCategory(products);
  const groupCount = groups.length;
  const [active, setActive] = useState(0);
  const quantity = cart.lines.reduce((sum, line) => sum + line.qty, 0);
  const unavailable = (product: Product) => !product.is_available || (product.track_stock && (product.stock_count ?? 0) <= 0);

  /* Highlight the menu tab for the section currently under the header (same as the HTML design). */
  useEffect(() => {
    let frame = 0;
    const updateActive = () => {
      frame = 0;
      const scrollPadding = Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
      let current = 0;
      for (let index = 0; index < groupCount; index += 1) {
        const section = document.getElementById(`menu-section-${index}`);
        if (!section) continue;
        const scrollMargin = Number.parseFloat(getComputedStyle(section).scrollMarginTop) || 0;
        if (section.getBoundingClientRect().top <= scrollPadding + scrollMargin + 1) current = index;
      }
      setActive((previous) => previous === current ? previous : current);
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(updateActive);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [groupCount]);

  return <div className="cm-menu">
    {products.length ? <>
      <nav className="cm-menu-tabs" aria-label="Menu sections">
        {groups.map((group, index) => <a
          key={group.category}
          className={index === active ? "is-active" : ""}
          href={`#menu-section-${index}`}
          aria-current={index === active ? "true" : undefined}
          onClick={(event) => {
            event.preventDefault();
            const section = document.getElementById(`menu-section-${index}`);
            if (!section) return;
            setActive(index);
            section.scrollIntoView({ behavior: "smooth", block: "start" });
            window.history.replaceState(null, "", `#menu-section-${index}`);
          }}
        >{group.category}</a>)}
      </nav>
      <div className="cm-menu-sections">{groups.map((group, index) => <section key={group.category} id={`menu-section-${index}`} className="cm-menu-section">
        <div className="cm-section-heading"><h2>{group.category}</h2><span>{group.products.length} {group.products.length === 1 ? "item" : "items"}</span></div>
        <div className="cm-product-grid">{group.products.map((product) => {
          const soldOut = unavailable(product);
          const noFulfilment = !product.available_for_delivery && !product.available_for_collection;
          const addDisabled = !isOpen || soldOut || noFulfilment;
          return <article className={`cm-product-row ${product.image ? "" : "cm-product-row--noimg"}`} key={product.id}>
            <button type="button" className="cm-product-copy" onClick={() => cart.openOptions(product.id)}>
              <span className="cm-product-name">{product.name}</span>
              <span className="cm-product-price">{zar(product.price_cents)}</span>
              {product.description && <span className="cm-product-description">{product.description}</span>}
              <span className="cm-product-tags">
                {product.promotionLabel && <PromotionTag label={product.promotionLabel} />}
                {highVolume && <HighVolumeNotice />}
                <span className="cm-status-tag">{product.ready_now || product.prep_minutes === 0 ? "Ready now" : `${product.prep_minutes} min prep`}</span>
                {product.available_for_delivery && <span className="cm-status-tag">Delivery</span>}
                {product.available_for_collection && <span className="cm-status-tag">Collection</span>}
                {soldOut
                  ? <span className="cm-status-tag cm-status-tag--danger">Sold out</span>
                  : noFulfilment
                    ? <span className="cm-status-tag cm-status-tag--danger">Unavailable</span>
                  : product.track_stock && product.stock_count !== null && product.stock_count <= 5 && <span className="cm-status-tag cm-status-tag--warning">Only {product.stock_count} left</span>}
              </span>
            </button>
            {product.image
              ? <div className="cm-product-media">
                <button type="button" className="cm-product-image" onClick={() => cart.openOptions(product.id)} aria-label={`Choose options for ${product.name}`}>
                  <Image src={product.image} alt="" fill sizes="112px" unoptimized loading="lazy" decoding="async" />
                </button>
                <button type="button" className="cm-add-button" disabled={addDisabled} aria-label={`Choose options for ${product.name}`} onClick={() => cart.openOptions(product.id)}>+</button>
              </div>
              : <button type="button" className="cm-add-button cm-add-button--inline" disabled={addDisabled} aria-label={`Choose options for ${product.name}`} onClick={() => cart.openOptions(product.id)}>+</button>}
          </article>;
        })}</div>
      </section>)}</div>
    </> : <p className="cm-empty-inline">This shop has no menu items right now.</p>}
    {quantity > 0 && <Link href="/cart" className="cm-floating-cart">
      <span className="cm-floating-cart-label"><span className="cm-floating-cart-count">{quantity}</span>View cart</span>
      <strong>{zar(cart.lines.reduce((sum, line) => sum + line.qty * line.priceCents, 0))}</strong>
    </Link>}
  </div>;
}
