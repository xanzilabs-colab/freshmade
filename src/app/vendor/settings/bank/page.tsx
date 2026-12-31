import { VendorSettingsForm } from "@/components/vendor/vendor-settings-form";
import { onlyPayShapEnabled } from "@/lib/env";

export default function VendorBankPage() {
  if (onlyPayShapEnabled()) {
    return <main className="vendor-page mx-auto max-w-3xl px-4 py-6">
      <p className="vendor-page-kicker">Payouts</p>
      <h1 className="mb-5 text-2xl font-black">Bank details not required</h1>
      <p className="card p-5 text-sm text-[var(--text-2)]">PayShap-only mode is active. Vendor payout bank details and proof of account are disabled.</p>
    </main>;
  }
  return <main className="vendor-page mx-auto max-w-3xl px-4 py-6"><p className="vendor-page-kicker">Payouts</p><h1 className="mb-5 text-2xl font-black">Payout bank details</h1><VendorSettingsForm kind="bank" /></main>;
}
