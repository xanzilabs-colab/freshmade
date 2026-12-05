import Link from "next/link";

const settings = [
  ["Business profile", "/vendor/settings/profile"],
  ["Opening hours", "/vendor/settings/hours"],
  ["Delivery and collection", "/vendor/settings/fulfilment"],
  ["Location", "/vendor/settings/location"],
  ["Bank details", "/vendor/settings/bank"],
];

export default function VendorSettingsPage() {
  return <main className="mx-auto max-w-xl px-4 py-6 pb-32"><Link href="/vendor" className="font-bold text-[var(--primary-700)]">← Vendor home</Link><h1 className="my-5 text-3xl font-black">Settings</h1><div className="space-y-3">{settings.map(([label, href]) => <Link className="card flex items-center justify-between p-4 font-semibold" key={href} href={href}>{label}<span aria-hidden>›</span></Link>)}</div></main>;
}
