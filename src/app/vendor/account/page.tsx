import Link from "next/link";
import { requireVendor } from "@/lib/auth";
import { VendorSignOut } from "@/components/vendor/vendor-signout";

export default async function VendorAccountPage() {
  const { vendor } = await requireVendor();

  return <main className="vendor-page vendor-account-page mx-auto max-w-xl px-4 py-6 pb-32">
    <Link href="/vendor" className="font-bold text-[var(--primary-700)]">← Vendor home</Link>
    <p className="vendor-page-kicker">Your account</p>
    <h1 className="my-2 text-3xl font-black">Account</h1>
    <section className="card mt-5 p-4">
      <h2 className="font-bold">{vendor.business_name}</h2>
      <p className="mt-1 text-sm text-[var(--text-2)]">Vendor account and sign-in settings.</p>
      <Link className="mt-4 inline-flex font-bold text-[var(--primary-700)]" href="/vendor/settings/security">Manage sign-in methods</Link>
    </section>
    <VendorSignOut />
  </main>;
}
