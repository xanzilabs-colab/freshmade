"use client";

import { createPortal } from "react-dom";
import { useEffect, useState } from "react";

export function OrdersBottomDock({ onReorder }: { onReorder?: () => void }) {
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (onReorder) setPortalTarget(document.body);
  }, [onReorder]);

  if (!onReorder) return null;
  const dock = <div className="cm-orders-dock">
    <button className="cm-orders-dock-cta" type="button" onClick={onReorder}><span aria-hidden>↻</span>Reorder</button>
  </div>;
  return portalTarget ? createPortal(dock, portalTarget) : dock;
}
