"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { useCart } from "./cart-store";

const items = [
  { href: "/order", label: "Home", icon: "⌂" },
  { href: "/orders", label: "Orders", icon: "▤" },
  { href: "/cart", label: "Cart", icon: "🛒" },
  { href: "/account", label: "Account", icon: "●" },
];
export function CustomerBottomNav() {
  const path = usePathname();
  const { lines } = useCart();
  const cartCount = lines.reduce((total, line) => total + line.qty, 0);
  useEffect(() => {
    if ("serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js").catch((error: unknown) => console.error("Service worker registration failed.", error));
  }, []);
  if (path === "/checkout" || path.startsWith("/dev/")) return null;
  return <nav aria-label="Customer navigation" className="fixed inset-x-0 bottom-0 z-30 mx-auto grid h-[calc(var(--nav-h)+env(safe-area-inset-bottom))] max-w-[480px] grid-cols-4 border-t border-[var(--line)] bg-white pb-[env(safe-area-inset-bottom)]">
    {items.map((item) => {
      const active = path === item.href || (item.href !== "/" && path.startsWith(`${item.href}/`));
      return <Link key={item.href} href={item.href} className={`relative flex flex-col items-center justify-center gap-0.5 text-xs ${active ? "font-bold text-[var(--primary-700)]" : "text-[var(--muted)]"}`}><span className="relative text-xl" aria-hidden>{item.icon}{item.href === "/cart" && cartCount > 0 && <span className="absolute -right-3 -top-2 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-[var(--danger)] px-1 text-[10px] font-bold text-white">{cartCount}</span>}</span><span>{item.label}</span>{active && <span className="absolute top-0 h-[3px] w-8 rounded-b bg-[var(--primary-600)]" />}</Link>;
    })}
  </nav>;
}
