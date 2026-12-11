import Link from "next/link";

export default function VendorPromotionBannersPage() {
  return <main className="vendor-page mx-auto max-w-3xl px-4 py-6 pb-32">
    <Link href="/vendor" className="font-bold text-[var(--primary-700)]">{"<"} Vendor home</Link>
    <p className="vendor-page-kicker">FreshMade marketplace</p>
    <h1 className="my-4 text-3xl font-black">Homepage banners</h1>
    <section className="card p-5">
      <h2 className="text-lg font-bold">Homepage campaigns are managed by FreshMade</h2>
      <p className="mt-2 text-sm leading-6 text-[var(--text-2)]">
        The promotional banners on the marketplace homepage are created and scheduled by our admin team.
        Your own menu offers continue to appear on your shop page and the items included in each offer.
      </p>
      <Link href="/vendor/promotions" className="btn btn-primary mt-4">Manage your menu offers</Link>
    </section>
  </main>;
}
