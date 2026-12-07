"use client";

import Link from "next/link";
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { customerSessionErrorMessage } from "@/lib/customer-session-error";

export type CartLine = { productId: string; vendorId: string; vendorSlug: string; vendorName: string; name: string; priceCents: number; qty: number; image?: string | null };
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
  const [sessionError, setSessionError] = useState("");
  const [dismissed, setDismissed] = useState(false);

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
          setSessionError(customerSessionErrorMessage(error));
        }
      })();
    }).catch((error: unknown) => setSessionError(customerSessionErrorMessage(error)));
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
