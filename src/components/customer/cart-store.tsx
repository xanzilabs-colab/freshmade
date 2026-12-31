"use client";

import Link from "next/link";
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { customerSessionErrorMessage } from "@/lib/customer-session-error";
import { ensureCustomerSession } from "@/lib/customer-session";
import { displayProductName } from "@/lib/product-display";
import { cartLineKey, type OptionSnapshot } from "@/lib/product-options";
import { CustomerItemOptionsSheet } from "./customer-item-options-sheet";
import { isAlcoholicShopText } from "@/lib/shop/alcohol";

export type CartLine = {
  lineKey: string;
  productId: string;
  vendorId: string;
  vendorSlug: string;
  vendorName: string;
  name: string;
  priceCents: number;
  qty: number;
  image?: string | null;
  department?: string;
  isFreshMarketListing?: boolean;
  freshMarketAmount?: string;
  freshMarketUnit?: string | null;
  freshMarketQtyScale?: number;
  freshMarketMaxQty?: number;
  scheduleWhenClosed?: boolean;
  scheduledReleaseAt?: string | null;
  estimatedDeliveryAt?: string | null;
  optionIds: string[];
  optionSnapshot: OptionSnapshot[];
  isButchery?: boolean;
  isAlcoholic?: boolean;
  isRestricted?: boolean;
  noteToButcher?: string;
};
export type AddCartLine = Omit<CartLine, "lineKey" | "qty"> & { qty?: number };
type CartContextValue = {
  lines: CartLine[];
  ready: boolean;
  add: (line: AddCartLine) => void;
  replace: (lineKey: string, line: AddCartLine) => void;
  remove: (lineKey: string) => void;
  setQty: (lineKey: string, qty: number) => void;
  setLineNote: (lineKey: string, note: string) => void;
  setScheduledShop: (scheduled: boolean) => void;
  clear: () => void;
  openOptions: (productId: string, lineKey?: string) => void;
};
const CartContext = createContext<CartContextValue | null>(null);

type PendingVendorChange = { vendorId: string; vendorName: string; lines: AddCartLine[] };

function addLineToCart(current: CartLine[], line: AddCartLine) {
  const displayLine = { ...line, name: displayProductName(line.name) };
  const lineKey = cartLineKey(displayLine.productId, displayLine.optionIds);
  const existing = current.find((item) => item.lineKey === lineKey);
  const maxQty = Math.min(50, displayLine.freshMarketMaxQty ?? 50);
  if (existing) {
    return current.map((item) => item.lineKey === lineKey
        ? { ...item, ...displayLine, noteToButcher: displayLine.noteToButcher ?? item.noteToButcher, lineKey, qty: Math.min(maxQty, item.qty + (displayLine.qty ?? 1)) }
      : item);
  }
  return [...current, { ...displayLine, lineKey, qty: Math.min(maxQty, displayLine.qty ?? 1) }];
}

function storedCartLines(): CartLine[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem("freshamade-cart") ?? "[]");
    if (!Array.isArray(stored)) return [];
    return stored.flatMap((item): CartLine[] => {
      if (!item || typeof item !== "object") return [];
      const line = item as Record<string, unknown>;
      if (
        typeof line.productId !== "string"
        || typeof line.vendorId !== "string"
        || typeof line.vendorSlug !== "string"
        || typeof line.vendorName !== "string"
        || typeof line.name !== "string"
        || typeof line.priceCents !== "number"
        || !Number.isSafeInteger(line.priceCents)
        || typeof line.qty !== "number"
        || !Number.isSafeInteger(line.qty)
        || line.qty < 1
      ) return [];
      const optionIds = Array.isArray(line.optionIds) && line.optionIds.every((id) => typeof id === "string")
        ? line.optionIds as string[]
        : [];
      const optionSnapshot = Array.isArray(line.optionSnapshot) ? line.optionSnapshot as OptionSnapshot[] : [];
      return [{
        lineKey: cartLineKey(line.productId, optionIds),
        productId: line.productId,
        vendorId: line.vendorId,
        vendorSlug: line.vendorSlug,
        vendorName: line.vendorName,
        name: displayProductName(line.name),
        priceCents: line.priceCents,
        qty: Math.min(line.qty, 50),
        ...(typeof line.image === "string" || line.image === null ? { image: line.image } : {}),
        ...(line.department === "shop" ? { department: "shop" } : {}),
        ...(line.isButchery === true ? { isButchery: true } : {}),
        ...(line.isAlcoholic === true || isAlcoholicShopText(line.name) ? { isAlcoholic: true } : {}),
        ...(line.isRestricted === true ? { isRestricted: true } : {}),
        ...(typeof line.noteToButcher === "string" ? { noteToButcher: line.noteToButcher.slice(0, 240) } : {}),
        ...(line.isFreshMarketListing === true ? { isFreshMarketListing: true } : {}),
        ...(typeof line.freshMarketAmount === "string" ? { freshMarketAmount: line.freshMarketAmount } : {}),
        ...(typeof line.freshMarketUnit === "string" || line.freshMarketUnit === null ? { freshMarketUnit: line.freshMarketUnit } : {}),
        ...(line.freshMarketQtyScale === 0.5 || line.freshMarketQtyScale === 1 ? { freshMarketQtyScale: line.freshMarketQtyScale } : {}),
        ...(typeof line.freshMarketMaxQty === "number" && Number.isSafeInteger(line.freshMarketMaxQty) && line.freshMarketMaxQty >= 0
          ? { freshMarketMaxQty: line.freshMarketMaxQty }
          : {}),
        ...(typeof line.scheduleWhenClosed === "boolean" ? { scheduleWhenClosed: line.scheduleWhenClosed } : {}),
        ...(typeof line.scheduledReleaseAt === "string" || line.scheduledReleaseAt === null ? { scheduledReleaseAt: line.scheduledReleaseAt } : {}),
        ...(typeof line.estimatedDeliveryAt === "string" || line.estimatedDeliveryAt === null ? { estimatedDeliveryAt: line.estimatedDeliveryAt } : {}),
        optionIds,
        optionSnapshot,
      }];
    });
  } catch {
    return [];
  }
}

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [lines, setLines] = useState<CartLine[]>([]);
  const [ready, setReady] = useState(false);
  const [selectedItem, setSelectedItem] = useState<{ productId: string; lineKey?: string } | null>(null);
  const [pendingVendorChange, setPendingVendorChange] = useState<PendingVendorChange | null>(null);
  const pendingVendorChangeRef = useRef<PendingVendorChange | null>(null);

  useEffect(() => {
    setLines(storedCartLines());
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    try { localStorage.setItem("freshamade-cart", JSON.stringify(lines)); } catch { /* Storage may be disabled. */ }
  }, [lines, ready]);

  const value = useMemo<CartContextValue>(() => ({
    lines,
    ready,
    add: (line) => {
      const hasEatsLines = lines.some((item) => item.department !== "shop");
      const hasDifferentVendor = lines.some((item) => item.vendorId !== line.vendorId);
      if (hasDifferentVendor && (line.department !== "shop" || hasEatsLines)) {
        const previous = pendingVendorChangeRef.current;
        const pending = previous?.vendorId === line.vendorId
          ? { ...previous, lines: [...previous.lines, line] }
          : { vendorId: line.vendorId, vendorName: line.vendorName, lines: [line] };
        pendingVendorChangeRef.current = pending;
        setPendingVendorChange(pending);
        return;
      }
      setLines((current) => addLineToCart(current, line));
    },
    replace: (lineKey, line) => setLines((current) => {
      const targetIndex = current.findIndex((item) => item.lineKey === lineKey);
      if (targetIndex < 0) return current;
      const currentLine = current[targetIndex];
      const replacement = currentLine.department === "shop"
        ? {
          ...line,
          vendorName: "Shop",
          department: "shop",
          scheduleWhenClosed: currentLine.scheduleWhenClosed,
          scheduledReleaseAt: currentLine.scheduledReleaseAt,
          estimatedDeliveryAt: currentLine.estimatedDeliveryAt,
          isButchery: currentLine.isButchery,
          isAlcoholic: currentLine.isAlcoholic,
          isRestricted: currentLine.isRestricted,
          noteToButcher: currentLine.noteToButcher,
        }
        : line;
      const next = [...current];
      next.splice(targetIndex, 1);
      const replacementKey = cartLineKey(replacement.productId, replacement.optionIds);
      const duplicateIndex = next.findIndex((item) => item.lineKey === replacementKey);
      if (duplicateIndex >= 0) {
        next[duplicateIndex] = { ...next[duplicateIndex], qty: Math.min(50, next[duplicateIndex].qty + (replacement.qty ?? 1)) };
      } else {
        next.splice(Math.min(targetIndex, next.length), 0, {
          ...replacement,
          lineKey: replacementKey,
          qty: Math.min(50, replacement.qty ?? 1),
        });
      }
      return next;
    }),
    remove: (lineKey) => setLines((current) => current.filter((line) => line.lineKey !== lineKey)),
    setQty: (lineKey, qty) => setLines((current) => qty < 1
      ? current.filter((line) => line.lineKey !== lineKey)
      : current.map((line) => line.lineKey === lineKey ? { ...line, qty: Math.min(50, qty) } : line)),
    setLineNote: (lineKey, note) => setLines((current) => current.map((line) =>
      line.lineKey === lineKey ? { ...line, noteToButcher: note.slice(0, 240) } : line)),
    setScheduledShop: (scheduled) => setLines((current) => {
      if (!current.some((line) => line.department === "shop" && line.scheduleWhenClosed !== scheduled)) return current;
      return current.map((line) => line.department === "shop"
        ? { ...line, scheduleWhenClosed: scheduled }
        : line);
    }),
    clear: () => setLines([]),
    openOptions: (productId, lineKey) => setSelectedItem({ productId, ...(lineKey ? { lineKey } : {}) }),
  }), [lines, ready]);
  function cancelVendorChange() {
    pendingVendorChangeRef.current = null;
    setPendingVendorChange(null);
  }
  function confirmVendorChange() {
    const pending = pendingVendorChangeRef.current;
    if (!pending) return;
    pendingVendorChangeRef.current = null;
    setPendingVendorChange(null);
    setLines(pending.lines.reduce<CartLine[]>((current, line) => addLineToCart(current, line), []));
  }
  const editingLine = selectedItem?.lineKey ? lines.find((line) => line.lineKey === selectedItem.lineKey) : undefined;

  return <CartContext.Provider value={value}>
    {children}
    {selectedItem && <CustomerItemOptionsSheet
      productId={selectedItem.productId}
      lines={lines}
      add={value.add}
      editingLine={editingLine}
      replace={value.replace}
      onClose={() => setSelectedItem(null)}
    />}
    {pendingVendorChange && <div className="cm-cart-vendor-change-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) cancelVendorChange();
    }}>
      <section className="cm-cart-vendor-change" role="dialog" aria-modal="true" aria-labelledby="cm-cart-vendor-change-title">
        <h2 id="cm-cart-vendor-change-title">Start a new order?</h2>
        <p>Orders from different Eats shops must be placed separately. Starting an order from <strong>{pendingVendorChange.vendorName}</strong> will replace the items currently in your cart.</p>
        <div>
          <button type="button" className="cm-button cm-button--secondary" onClick={cancelVendorChange}>Keep current order</button>
          <button type="button" className="cm-button" onClick={confirmVendorChange}>Start new order</button>
        </div>
      </section>
    </div>}
  </CartContext.Provider>;
}

export function useCart() {
  const value = useContext(CartContext);
  if (!value) throw new Error("useCart must be rendered inside CartProvider.");
  return value;
}

export function CustomerSession() {
  const [sessionError, setSessionError] = useState("");
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    try {
      setDismissed(sessionStorage.getItem("freshamade-customer-session-error-dismissed") === "1");
    } catch {
      setDismissed(false);
    }
  }, []);

  useEffect(() => {
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) return;
    void ensureCustomerSession().catch((error: unknown) => setSessionError(customerSessionErrorMessage(error)));
  }, []);

  function dismissSessionError() {
    try {
      sessionStorage.setItem("freshamade-customer-session-error-dismissed", "1");
    } catch {
      setDismissed(true);
      return;
    }
    setDismissed(true);
  }

  if (!sessionError || dismissed) return null;
 return <aside role="alert" className="cm-session-alert">
  <p>{sessionError}</p>
  <div className="cm-session-alert-actions">
    <Link href="/account/sign-in" className="cm-button cm-button--small">Sign in</Link>
    <button type="button" className="cm-link-button" onClick={dismissSessionError}>Dismiss</button>
  </div>
</aside>;
}
