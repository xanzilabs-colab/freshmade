import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Rider portal | Freshamade", robots: { index: false, follow: false }, manifest: "/driver/manifest.webmanifest" };
export default function DriverLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-h-screen bg-white text-[17px]"><header className="sticky top-0 z-10 bg-gray-900 text-white"><div className="mx-auto flex h-14 max-w-3xl items-center justify-between gap-3 px-4"><Link className="shrink-0 font-extrabold" href="/driver">Freshamade Rider</Link><nav aria-label="Driver navigation" className="flex min-w-0 gap-3 overflow-x-auto whitespace-nowrap text-xs sm:gap-4 sm:text-sm"><Link href="/driver">Board</Link><Link href="/driver/active">Active</Link><Link href="/driver/history">History</Link><Link href="/driver/map">Map</Link><Link href="/driver/earnings">Earnings</Link></nav></div></header>{children}</div>;
}
