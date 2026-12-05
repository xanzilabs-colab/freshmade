import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Rider portal | Freshamade", robots: { index: false, follow: false }, manifest: "/driver/manifest.webmanifest" };
export default function DriverLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-h-screen bg-white text-[17px]"><header className="sticky top-0 z-10 bg-gray-900 text-white"><div className="mx-auto flex h-14 max-w-3xl items-center justify-between px-4"><Link className="font-extrabold" href="/driver">Freshamade Rider</Link><nav className="flex gap-4 text-sm"><Link href="/driver">Board</Link><Link href="/driver/active">Active</Link><Link href="/driver/map">Map</Link><Link href="/driver/earnings">Earnings</Link></nav></div></header>{children}</div>;
}
