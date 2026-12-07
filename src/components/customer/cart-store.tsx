"use client";

import Link from "next/link";
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { customerSessionErrorMessage } from "@/lib/customer-session-error";
import { ensureCustomerSession } from "@/lib/customer-session";
import { cartLineKey, type OptionSnapshot } from "@/lib/product-options";
import { CustomerItemOptionsSheet } from "./customer-item-options-sheet";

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
  optionIds: string[];
  optionSnapshot: OptionSnapshot[];
};
export type AddCartLine = Omit<CartLine, "lineKey" | "qty"> & { qty?: number };
type CartContextValue = {
  lines: CartLine[];
  add: (line: AddCartLine) => void;
  setQty: (lineKey: string, qty: number) => void;
  clear: () => void;
  openOptions: (productId: string) => void;
};
const CartContext = createContext<CartContextValue | null>(null);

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
        name: line.name,
        priceCents: line.priceCents,
        qty: Math.min(line.qty, 50),
        ...(typeof line.image === "string" || line.image === null ? { image: line.image } : {}),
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
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);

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
    add: (line) => setLines((current) => {
      const lineKey = cartLineKey(line.productId, line.optionIds);
      const existing = current.find((item) => item.lineKey === lineKey);
      if (existing) {
        return current.map((item) => item.lineKey === lineKey ? { ...item, qty: Math.min(50, item.qty + (line.qty ?? 1)) } : item);
      }
      return [...current, { ...line, lineKey, qty: Math.min(50, line.qty ?? 1) }];
    }),
    setQty: (lineKey, qty) => setLines((current) => qty < 1
      ? current.filter((line) => line.lineKey !== lineKey)
      : current.map((line) => line.lineKey === lineKey ? { ...line, qty: Math.min(50, qty) } : line)),
    clear: () => setLines([]),
    openOptions: setSelectedProductId,
  }), [lines]);

  return <CartContext.Provider value={value}>
    {children}
    {selectedProductId && <CustomerItemOptionsSheet
      productId={selectedProductId}
      lines={lines}
      add={value.add}
      onClose={() => setSelectedProductId(null)}
    />}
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
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) return;
    void ensureCustomerSession().catch((error: unknown) => setSessionError(customerSessionErrorMessage(error)));
  }, []);

  if (!sessionError || dismissed) return null;
  return <aside role="alert" className="fixed inset-x-3 top-3 z-[100] mx-auto max-w-xl rounded-2xl border border-[var(--warn)] bg-[var(--warn-bg)] p-4 text-sm text-[var(--warn)] shadow-lg">
    <p>{sessionError}</p>
    <div className="mt-3 flex items-center gap-3">
      <Link href="/account/sign-in" className="btn btn-secondary min-h-11 bg-white">Sign in</Link>
      <button type="button" className="min-h-11 px-3 font-semibold underline" onClick={() => setDismissed(true)}>Dismiss</button>
    </div>
  </aside>;
}
