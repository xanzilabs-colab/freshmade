import Link from "next/link";
import { MenuList } from "@/components/vendor/menu-list";

export default function MenuPage() { return <main className="vendor-page mx-auto max-w-3xl px-4 py-6"><Link href="/vendor" className="text-sm font-bold text-[var(--primary-700)]">{"<"} Vendor home</Link><p className="vendor-page-kicker">Your storefront</p><h1 className="my-2 text-3xl font-black">Your menu</h1><MenuList /></main>; }
