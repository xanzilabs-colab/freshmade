"use client";

import Link from "next/link";
import { createPortal } from "react-dom";
import { useEffect, useState } from "react";

export function OrdersBottomDock({ onReorder }: { onReorder?: () => void }) {
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);
  useEffect(() => setPortalTarget(document.body), []);

  const dock = <div className="cm-orders-dock">
    {onReorder && <button className="cm-orders-dock-cta" type="button" onClick={onReorder}><span aria-hidden>↻</span>Reorder</button>}
    <nav className="cm-orders-tabbar" aria-label="Main navigation">
      <Link href="/order" aria-label="Home"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z" /></svg></Link>
      <Link href="/orders" className="is-current" aria-current="page"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6" /></svg>Orders</Link>
      <Link href="/cart" aria-label="Cart"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4h2l2.5 11h10L20 7H6" /><circle cx="9" cy="20" r="1.3" /><circle cx="17" cy="20" r="1.3" /></svg></Link>
      <Link href="/account" aria-label="Account"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21c1-5 15-5 16 0" /></svg></Link>
    </nav>
  </div>;
  return portalTarget ? createPortal(dock, portalTarget) : dock;
}
