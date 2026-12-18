"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { zar } from "@/lib/money";
import { groupByMenuCategory } from "@/lib/menu-categories";
import { useCart } from "./cart-store";
import { PromotionTag } from "./promotion-tag";
import { HighVolumeNotice } from "./high-volume-notice";
import { StockCount } from "./stock-count";
import { MarketCategoryIllustration } from "@/components/category-icon";

export type MenuProduct = {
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
  order_count: number;
};

export function ProductList({ products, isOpen, highVolume, vendorSlug, categoryHierarchy }: { products: MenuProduct[]; isOpen: boolean; highVolume: boolean; vendorSlug: string; categoryHierarchy?: { categories: { id: string; slug: string; name: string; parent_id: string | null }[]; vendorCategoryId: string | null } }) {
  const cart = useCart();
  const router = useRouter();
  const groups = groupByMenuCategory(products);
  const popularProducts = products.filter((product) => product.order_count > 0).sort((a, b) => b.order_count - a.order_count).slice(0, 8);
  const hasPopular = popularProducts.length > 0;
  const groupCount = groups.length + Number(hasPopular);
  const [active, setActive] = useState(0);
  const [expandedDepartment, setExpandedDepartment] = useState<string | null>(null);
  const [selectedSubcategory, setSelectedSubcategory] = useState<string | null>(null);
  const menuTabsRef = useRef<HTMLElement | null>(null);
  const pendingActiveRef = useRef<number | null>(null);
  const pendingScrollTimerRef = useRef<number | null>(null);
  const quantity = cart.lines.reduce((sum, line) => sum + line.qty, 0);
  const unavailable = (product: MenuProduct) => !product.is_available || (product.track_stock && (product.stock_count ?? 0) <= 0);
  const hierarchyCategories = categoryHierarchy?.categories ?? [];
  const hierarchyDepartments = hierarchyCategories.filter((category) => category.parent_id === null);
  const selectedDepartmentCategory = hierarchyDepartments.find((category) => category.id === expandedDepartment) ?? null;
  const departmentSubcategories = selectedDepartmentCategory
    ? hierarchyCategories.filter((category) => category.parent_id === selectedDepartmentCategory.id)
    : [];
  const usesHierarchy = hierarchyDepartments.length > 0;

  const finishPendingNavigation = useCallback(() => {
    const pending = pendingActiveRef.current;
    pendingActiveRef.current = null;
    pendingScrollTimerRef.current = null;
    if (pending !== null) setActive(pending);
  }, []);

  /* Highlight the menu tab for the section currently under the header (same as the HTML design). */
  useEffect(() => {
    let frame = 0;
    const updateActive = () => {
      frame = 0;
      if (pendingActiveRef.current !== null) {
        if (pendingScrollTimerRef.current !== null) window.clearTimeout(pendingScrollTimerRef.current);
        pendingScrollTimerRef.current = window.setTimeout(finishPendingNavigation, 180);
        return;
      }
      const scrollPadding = Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
      let current = 0;
      const pageBottom = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight);
      if (pageBottom > window.innerHeight && window.scrollY + window.innerHeight >= pageBottom - 2) {
        current = groupCount - 1;
      } else {
        for (let index = 0; index < groupCount; index += 1) {
          const section = document.getElementById(`menu-section-${index}`);
          if (!section) continue;
          const scrollMargin = Number.parseFloat(getComputedStyle(section).scrollMarginTop) || 0;
          if (section.getBoundingClientRect().top <= scrollPadding + scrollMargin + 1) current = index;
        }
      }
      setActive((previous) => previous === current ? previous : current);
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(updateActive);
    };
    const cancelPendingNavigation = () => {
      if (pendingActiveRef.current === null) return;
      pendingActiveRef.current = null;
      if (pendingScrollTimerRef.current !== null) window.clearTimeout(pendingScrollTimerRef.current);
      pendingScrollTimerRef.current = null;
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("wheel", cancelPendingNavigation, { passive: true });
    window.addEventListener("touchstart", cancelPendingNavigation, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("wheel", cancelPendingNavigation);
      window.removeEventListener("touchstart", cancelPendingNavigation);
      if (frame) window.cancelAnimationFrame(frame);
      if (pendingScrollTimerRef.current !== null) window.clearTimeout(pendingScrollTimerRef.current);
    };
  }, [finishPendingNavigation, groupCount]);

  return <div className="cm-menu">
    {products.length ? <>
      {usesHierarchy ? <nav ref={menuTabsRef} className="cm-menu-tabs cm-menu-tabs--departments" aria-label="Menu departments">
        {expandedDepartment ? <>
          {hierarchyDepartments.filter((department) => department.id !== expandedDepartment).map((department) => <button
            type="button"
            key={department.id}
            className="cm-menu-department cm-menu-department--leaving"
            onClick={() => { setExpandedDepartment(department.id); setSelectedSubcategory(null); }}
            tabIndex={-1}
          >
            <MarketCategoryIllustration name={department.name} className="cm-menu-department-image" />
            <span>{department.name}</span>
          </button>)}
          <button type="button" className="cm-menu-department cm-menu-department--active is-expanded" onClick={() => { setExpandedDepartment(null); setSelectedSubcategory(null); }}>
            <MarketCategoryIllustration name={selectedDepartmentCategory?.name} className="cm-menu-department-image" />
            <span>{selectedDepartmentCategory?.name ?? "Department"}</span>
          </button>
          <div className="cm-menu-subcategories" aria-label={`${selectedDepartmentCategory?.name ?? ""} subcategories`}>
            {departmentSubcategories.map((subcategory) => <button
              type="button"
              key={subcategory.id}
              className={selectedSubcategory === subcategory.id ? "is-active" : ""}
              onClick={() => {
                setSelectedSubcategory(subcategory.id);
                const target = groups.findIndex((group) => {
                  const value = group.category.toLowerCase();
                  return value.includes(subcategory.name.toLowerCase()) || value.includes(subcategory.slug.toLowerCase());
                });
                if (target >= 0) {
                  const section = document.getElementById(`menu-section-${target + Number(hasPopular)}`);
                  section?.scrollIntoView({ behavior: "smooth", block: "start" });
                }
              }}
            >
              <MarketCategoryIllustration name={subcategory.name} className="cm-menu-department-image" />
              <span>{subcategory.name}</span>
            </button>)}
          </div>
        </> : hierarchyDepartments.map((department) => <button
          type="button"
          key={department.id}
          className="cm-menu-department"
          onClick={() => { setExpandedDepartment(department.id); setSelectedSubcategory(null); }}
        >
          <MarketCategoryIllustration name={department.name} className="cm-menu-department-image" />
          <span>{department.name}</span>
        </button>)}
      </nav> : <nav ref={menuTabsRef} className="cm-menu-tabs" aria-label="Menu sections">
        {[...(hasPopular ? [{ category: "Popular" }] : []), ...groups.map((group) => ({ category: group.category }))].map((group, index) => <a
          key={group.category}
          data-menu-index={index}
          className={index === active ? "is-active" : ""}
          href={`#menu-section-${index}`}
          aria-current={index === active ? "true" : undefined}
          onClick={(event) => {
            event.preventDefault();
            const section = document.getElementById(`menu-section-${index}`);
            if (!section) return;
            if (pendingScrollTimerRef.current !== null) window.clearTimeout(pendingScrollTimerRef.current);
            pendingActiveRef.current = index;
            setActive(index);
            const nav = menuTabsRef.current;
            if (nav) {
              const navBounds = nav.getBoundingClientRect();
              const tabBounds = event.currentTarget.getBoundingClientRect();
              const centeredLeft = nav.scrollLeft + tabBounds.left - navBounds.left - (nav.clientWidth - tabBounds.width) / 2;
              nav.scrollTo({ left: centeredLeft, behavior: "smooth" });
            }
            pendingScrollTimerRef.current = window.setTimeout(finishPendingNavigation, 180);
            section.scrollIntoView({ behavior: "smooth", block: "start" });
            window.history.replaceState(null, "", `#menu-section-${index}`);
          }}
        >{group.category}</a>)}
      </nav>}
      <div className="cm-menu-sections">
        {hasPopular && <section id="menu-section-0" className="cm-menu-section cm-popular-section">
          <div className="cm-section-heading"><h2>Popular</h2><span>Most ordered</span></div>
          <div className="cm-popular-row">{popularProducts.map((product) => <article className="cm-popular-card" key={product.id}>
            <button type="button" className={`cm-popular-image ${product.image ? "" : "is-empty"}`} onClick={() => router.push(`/v/${vendorSlug}/i/${product.id}`)} aria-label={`View ${product.name}`}>
              {product.image && <Image src={product.image} alt="" fill sizes="156px" unoptimized loading="lazy" decoding="async" />}
              <span>Popular</span>
            </button>
            <button type="button" className="cm-popular-add" disabled={!isOpen || !product.is_available || (product.track_stock && (product.stock_count ?? 0) <= 0) || (!product.available_for_delivery && !product.available_for_collection)} aria-label={`Choose options for ${product.name}`} onClick={() => router.push(`/v/${vendorSlug}/i/${product.id}`)}><Image src="/assets/icons-more/plus.png" alt="" width={28} height={28} unoptimized /></button>
            <button type="button" className="cm-popular-details" onClick={() => router.push(`/v/${vendorSlug}/i/${product.id}`)}>
              <strong>{product.name}</strong><span>{zar(product.price_cents)}</span>
              {product.track_stock && product.stock_count !== null && <StockCount count={product.stock_count} />}
            </button>
          </article>)}</div>
        </section>}
        {groups.map((group, groupIndex) => {
          const index = groupIndex + Number(hasPopular);
          return <section key={group.category} id={`menu-section-${index}`} className="cm-menu-section">
        <div className="cm-section-heading"><h2>{group.category}</h2><span>{group.products.length} {group.products.length === 1 ? "item" : "items"}</span></div>
        <div className="cm-product-grid">{group.products.map((product) => {
          const soldOut = unavailable(product);
          const noFulfilment = !product.available_for_delivery && !product.available_for_collection;
          const addDisabled = !isOpen || soldOut || noFulfilment;
          return <article className="cm-product-row" key={product.id}>
            <button type="button" className={`cm-product-image ${product.image ? "" : "is-empty"}`} onClick={() => router.push(`/v/${vendorSlug}/i/${product.id}`)} aria-label={`View ${product.name}`}>
              {product.image && <Image src={product.image} alt="" fill sizes="118px" unoptimized loading="lazy" decoding="async" />}
            </button>
            <button type="button" className="cm-product-copy" onClick={() => router.push(`/v/${vendorSlug}/i/${product.id}`)}>
              <span className="cm-product-heading"><span className="cm-product-name">{product.name}</span><span className="cm-product-price">{zar(product.price_cents)}</span></span>
              {product.description && <span className="cm-product-description">{product.description}</span>}
              <span className="cm-product-tags">
                {product.promotionLabel && <PromotionTag label={product.promotionLabel} />}
                {highVolume && <HighVolumeNotice />}
                <span className="cm-status-tag">{product.ready_now || product.prep_minutes === 0 ? "Ready now" : `${product.prep_minutes} min`}</span>
                {product.track_stock && product.stock_count !== null
                  ? <StockCount count={product.stock_count} />
                  : soldOut
                    ? <span className="cm-status-tag cm-status-tag--danger">Sold out</span>
                  : noFulfilment
                    ? <span className="cm-status-tag cm-status-tag--danger">Unavailable</span>
                    : null}
              </span>
            </button>
            <button type="button" className="cm-add-button" disabled={addDisabled} aria-label={`Choose options for ${product.name}`} onClick={() => router.push(`/v/${vendorSlug}/i/${product.id}`)}><Image src="/assets/icons-more/plus.png" alt="" width={32} height={32} unoptimized /></button>
          </article>;
        })}</div>
      </section>;
        })}
      </div>
    </> : <p className="cm-empty-inline">This shop has no menu items right now.</p>}
    {quantity > 0 && <Link href="/cart" className="cm-floating-cart">
      <span className="cm-floating-cart-label"><span className="cm-floating-cart-count">{quantity}</span>View cart</span>
      <strong>{zar(cart.lines.reduce((sum, line) => sum + line.qty * line.priceCents, 0))}</strong>
    </Link>}
  </div>;
}
