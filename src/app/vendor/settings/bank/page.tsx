import { VendorSettingsForm } from "@/components/vendor/vendor-settings-form";

export default function VendorBankPage() {
  return <main className="vendor-page mx-auto max-w-3xl px-4 py-6"><p className="vendor-page-kicker">Payouts</p><h1 className="mb-5 text-2xl font-black">Payout bank details</h1><VendorSettingsForm kind="bank" /></main>;
}
