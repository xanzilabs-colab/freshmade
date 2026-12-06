import { VendorSettingsForm } from "@/components/vendor/vendor-settings-form";

export default function VendorLocationPage() {
  return <main className="vendor-page mx-auto max-w-3xl px-4 py-6"><p className="vendor-page-kicker">Shop details</p><h1 className="mb-5 text-2xl font-black">Pickup location</h1><VendorSettingsForm kind="location" /></main>;
}
