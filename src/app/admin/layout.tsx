import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Admin | Freshamade", robots: { index: false, follow: false } };
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-h-screen bg-[var(--bg)]"><header className="bg-gray-900 text-white"><div className="mx-auto flex min-h-14 max-w-6xl items-center justify-between gap-4 px-4"><Link className="font-extrabold" href="/admin">Freshamade Admin</Link><nav className="flex gap-4 text-sm"><Link href="/admin/vendors">Vendors</Link><Link href="/admin/payouts">Payouts</Link><Link href="/admin/orders">Orders</Link></nav></div></header>{children}</div>;
}
