"use client";

import { createContext, useContext, useEffect, useMemo, useState } from "react";

export type CartLine = { productId: string; vendorId: string; vendorSlug: string; vendorName: string; name: string; priceCents: number; qty: number };
type CartContextValue = { lines: CartLine[]; add: (line: Omit<CartLine, "qty">) => void; setQty: (productId: string, qty: number) => void; clear: () => void };
const CartContext = createContext<CartContextValue | null>(null);

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [lines, setLines] = useState<CartLine[]>([]);
  useEffect(() => {
    try { setLines(JSON.parse(localStorage.getItem("freshamade-cart") ?? "[]") as CartLine[]); } catch { setLines([]); }
  }, []);
  useEffect(() => {
    try { localStorage.setItem("freshamade-cart", JSON.stringify(lines)); } catch { /* Storage may be disabled. */ }
  }, [lines]);
  const value = useMemo<CartContextValue>(() => ({
    lines,
    add: (line) => setLines((current) => {
      const existing = current.find((item) => item.productId === line.productId);
      return existing ? current.map((item) => item.productId === line.productId ? { ...item, qty: item.qty + 1 } : item) : [...current, { ...line, qty: 1 }];
    }),
    setQty: (productId, qty) => setLines((current) => qty < 1 ? current.filter((line) => line.productId !== productId) : current.map((line) => line.productId === productId ? { ...line, qty } : line)),
    clear: () => setLines([]),
  }), [lines]);
  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const value = useContext(CartContext);
  if (!value) throw new Error("useCart must be rendered inside CartProvider.");
  return value;
}

export function CustomerSession() {
  useEffect(() => {
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) return;
    import("@/lib/supabase/browser").then(({ supabaseBrowser }) => {
      void (async () => {
        try {
          const supabase = supabaseBrowser();
          const { data, error } = await supabase.auth.getSession();
          if (error) throw error;
          if (!data.session) {
            const { error: signInError } = await supabase.auth.signInAnonymously();
            if (signInError) throw signInError;
          }
        } catch (error) {
          console.error("Could not start customer session.", error);
        }
      })();
    }).catch((error: unknown) => console.error("Could not start customer session.", error));
  }, []);
  return null;
}
