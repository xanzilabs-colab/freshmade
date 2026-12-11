import Link from "next/link";
import { VendorSubscriptions } from "@/components/vendor/vendor-subscriptions";

export default function VendorSubscriptionsPage() {
  return <main className="vendor-page mx-auto max-w-3xl px-4 py-6 pb-32">
    <Link href="/vendor" className="text-sm font-bold text-[var(--primary-700)]">{"<"} Vendor home</Link>
    <p className="vendor-page-kicker">Store access</p>
    <h1 className="my-2 text-3xl font-black">Subscriptions</h1>
    <p className="vendor-page-intro">Manage your trial, daily or weekly store access.</p>
    <VendorSubscriptions />
  </main>;
}
