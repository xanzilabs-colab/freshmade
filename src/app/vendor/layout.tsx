import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Vendor portal | Freshamade", robots: { index: false, follow: false }, manifest: "/vendor/manifest.webmanifest" };
const nav = [
  { href: "/vendor", label: "Home" },
  { href: "/vendor/orders", label: "Orders" },
  { href: "/vendor/menu", label: "Menu" },
  { href: "/vendor/promotions", label: "Promotions" },
  { href: "/vendor/analytics", label: "Analytics" },
  { href: "/vendor/reports", label: "Reports" },
  { href: "/vendor/share", label: "Share" },
  { href: "/vendor/wallet", label: "Wallet" },
  { href: "/vendor/settings/hours", label: "Hours" },
  { href: "/vendor/settings", label: "Settings" },
];
export default function VendorLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-h-screen bg-[var(--bg)]"><header className="sticky top-0 z-10 bg-[var(--primary-900)] text-white"><div className="mx-auto flex h-14 max-w-4xl items-center gap-5 px-4"><Link className="shrink-0 font-extrabold" href="/vendor">Freshamade <span className="font-normal opacity-75">· Vendor</span></Link><nav className="flex min-w-0 flex-1 gap-4 overflow-x-auto whitespace-nowrap text-sm">{nav.map((item) => <Link className="py-2" key={item.href} href={item.href}>{item.label}</Link>)}</nav></div></header>{children}</div>;
}
