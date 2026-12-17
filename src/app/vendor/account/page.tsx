import Link from "next/link";
import { requireVendor } from "@/lib/auth";
import { VendorSignOut } from "@/components/vendor/vendor-signout";

export default async function VendorAccountPage() {
  const { vendor } = await requireVendor();
  const proxyReviewDeadline = vendor.proxy_approved_at
    ? new Date(new Date(vendor.proxy_approved_at).getTime() + 7 * 24 * 60 * 60 * 1000)
    : null;
  const proxyReviewExpired = Boolean(proxyReviewDeadline && proxyReviewDeadline.getTime() <= Date.now());

  return <main className="vendor-page vendor-account-page mx-auto max-w-xl px-4 py-6 pb-32">
    <Link href="/vendor" className="font-bold text-[var(--primary-700)]">{"<"} Vendor home</Link>
    <p className="vendor-page-kicker">Your account</p>
    <h1 className="my-2 text-3xl font-black">Account</h1>
    {vendor.status === "proxy_approved" && !proxyReviewExpired && <section className="vendor-note" role="status">
      <strong>Temporary approval · Fetcha review in progress</strong>
      <p className="mt-1">The Fetcha team is reviewing your shop details and documents. You may open your shop temporarily. If the review is not complete within 7 days, orders will pause automatically.</p>
      {proxyReviewDeadline && <p className="mt-1">Review deadline: {proxyReviewDeadline.toLocaleString()}.</p>}
      <Link href="/vendor" className="mt-2 inline-flex font-bold underline">Go to vendor home</Link>
    </section>}
    {((vendor.status === "pending_review" && vendor.proxy_approved_at) || (vendor.status === "proxy_approved" && proxyReviewExpired)) && <section className="vendor-note" role="status">
      <strong>Awaiting Fetcha team review</strong>
      <p className="mt-1">Your temporary approval has ended and the shop is paused. The team is reviewing your account, shop information, and documents. You do not need to submit again; check your vendor home for updates or contact Support if you have new information.</p>
      <Link href="/vendor/help" className="mt-2 inline-flex font-bold underline">Contact Fetcha Support</Link>
    </section>}
    {vendor.status === "rejected" && <section className="vendor-note" role="status">
      <strong>Application not approved</strong>
      <p className="mt-1">{vendor.status_reason || "The Fetcha team could not approve this vendor application."} Contact Support if you need clarification.</p>
      <Link href="/vendor/help" className="mt-2 inline-flex font-bold underline">Contact Fetcha Support</Link>
    </section>}
    <section className="card mt-5 p-4">
      <h2 className="font-bold">{vendor.business_name}</h2>
      <p className="mt-1 text-sm text-[var(--text-2)]">Vendor account and sign-in settings.</p>
      <Link className="mt-4 inline-flex font-bold text-[var(--primary-700)]" href="/vendor/settings/security">Manage sign-in methods</Link>
    </section>
    <section className="card mt-5 p-4">
      <h2 className="font-bold">Boost your store</h2>
      <p className="mt-1 text-sm text-[var(--text-2)]">Purchase a capped routing preference for shop-department vendors.</p>
      <Link className="mt-4 inline-flex font-bold text-[var(--primary-700)]" href="/vendor/boost">View boost options</Link>
    </section>
    <VendorSignOut />
  </main>;
}
