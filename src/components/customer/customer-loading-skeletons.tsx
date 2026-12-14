import Image from "next/image";

function Bone({ className = "" }: { className?: string }) {
  return <span className={`cm-skeleton-bone ${className}`} aria-hidden="true" />;
}

function VendorCardSkeleton() {
  return <article className="cm-vendor-skeleton" aria-hidden="true">
    <div className="cm-vendor-skeleton-photo">
      <Bone className="is-photo" />
      <Bone className="is-logo" />
    </div>
    <div className="cm-vendor-skeleton-heading"><Bone className="is-title" /><Bone className="is-status" /></div>
    <Bone className="is-subtitle" />
    <div className="cm-vendor-skeleton-tags"><Bone /><Bone /></div>
    <div className="cm-vendor-skeleton-menu"><Bone /><Bone /><Bone /></div>
  </article>;
}

export function MarketLoadingSkeleton() {
  return <section className="cm-section cm-market-loading" role="status" aria-label="Loading local shops" aria-busy="true">
    <Image className="cm-market-loading-runner" src="/fetcha-assets/runner-teal.png" alt="" width={1134} height={968} />
    <div className="cm-section-heading"><Bone className="is-section-title" /><Bone className="is-count" /></div>
    <div className="cm-vendor-grid">{[0, 1, 2].map((item) => <VendorCardSkeleton key={item} />)}</div>
  </section>;
}

export function FavouriteLoadingSkeleton() {
  return <article className="cm-favourite-skeleton" aria-hidden="true">
    <div className="cm-favourite-photo">
      <Bone className="is-photo" />
      <Bone className="is-status" />
    </div>
    <div className="cm-favourite-copy"><span><Bone className="is-title" /><Bone className="is-subtitle" /></span><Bone className="is-chevron" /></div>
    <div className="cm-favourite-methods"><Bone /><Bone /></div>
  </article>;
}

function CartLineSkeleton() {
  return <div className="cm-cart-loading-line" aria-hidden="true">
    <Bone className="is-thumb" />
    <span className="cm-cart-loading-copy"><Bone className="is-title" /><Bone className="is-options" /><Bone className="is-price" /></span>
    <Bone className="is-quantity" />
  </div>;
}

export function CartLoadingSkeleton() {
  return <section className="cm-cart-loading" role="status" aria-label="Loading your cart" aria-busy="true">
    <div className="cm-cart-loading-store">
      <Bone className="is-store-mark" />
      <span><Bone className="is-store-label" /><Bone className="is-store-name" /></span>
    </div>
    <div className="cm-cart-loading-stats"><div><Bone /><Bone /></div><div><Bone /><Bone /></div></div>
    <div className="cm-cart-loading-panel">
      <CartLineSkeleton />
      <CartLineSkeleton />
      <Bone className="is-add-more" />
      <div className="cm-cart-loading-info"><Bone className="is-info-icon" /><span><Bone /><Bone /></span></div>
      <div className="cm-cart-loading-summary">
        <Bone className="is-summary-title" />
        <Bone className="is-summary-row" />
        <Bone className="is-summary-row" />
        <Bone className="is-summary-total" />
        <Bone className="is-checkout" />
      </div>
    </div>
  </section>;
}

function OrderCardSkeleton() {
  return <article className="cm-order-card cm-order-skeleton-card" aria-hidden="true">
    <div className="cm-order-skeleton-heading"><span><Bone className="is-title" /><Bone className="is-meta" /></span><Bone className="is-total" /></div>
    <Bone className="is-items" />
    <div className="cm-order-progress"><i /><i /><i /><i /></div>
    <Bone className="is-status" />
    <div className="cm-order-skeleton-actions"><Bone /><Bone /></div>
  </article>;
}

export function OrdersLoadingSkeleton() {
  return <div className="cm-orders-list" role="status" aria-label="Loading your orders" aria-busy="true">
    <OrderCardSkeleton />
    <OrderCardSkeleton />
  </div>;
}

export function OrderDetailLoadingSkeleton() {
  return <div className="cm-order-detail-skeleton" role="status" aria-label="Loading order details" aria-busy="true">
    <div className="cm-order-skeleton-title"><span><Bone className="is-title" /><Bone className="is-meta" /></span><Bone className="is-total" /></div>
    <section className="cm-order-hero"><Bone className="is-eyebrow" /><Bone className="is-status" /></section>
    <section className="cm-order-section cm-order-skeleton-tracking">
      <div className="cm-order-progress"><i /><i /><i /><i /></div>
      <div className="cm-order-skeleton-timeline">{[0, 1, 2, 3].map((item) => <Bone key={item} />)}</div>
    </section>
    <section className="cm-order-section cm-order-skeleton-lines">
      <Bone className="is-section-title" /><Bone className="is-line" /><Bone className="is-line" />
    </section>
    <section className="cm-order-section cm-order-skeleton-receipt">
      <Bone className="is-section-title" /><Bone className="is-line" /><Bone className="is-line" /><Bone className="is-line" /><Bone className="is-total" />
    </section>
  </div>;
}
