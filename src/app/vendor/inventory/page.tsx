import Link from "next/link";
import { VendorInventoryControls } from "@/components/vendor/inventory-controls";
import { DAILY_STOCK_RESET_TIME } from "@/lib/daily-stock";
import { hasSupabaseEnv } from "@/lib/env";
import { requireVendor } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function VendorInventoryPage() {
  if (!hasSupabaseEnv()) {
    return <main className="vendor-page"><div className="card p-5"><h1>Configure Supabase</h1><p className="vendor-sub">Set up the environment to manage stock.</p></div></main>;
  }
  await requireVendor();

  return <main className="vendor-page mx-auto max-w-3xl px-4 py-6 pb-32">
    <Link href="/vendor" className="text-sm font-bold text-[var(--primary-700)]">{"<"} Vendor home</Link>
    <p className="vendor-page-kicker">Daily operations</p>
    <h1 className="my-2 text-3xl font-black">Stock confirmation</h1>
    <p className="vendor-page-intro">Confirm every item after {DAILY_STOCK_RESET_TIME} SAST. Save to clear the daily stock block, then return Home to open your shop.</p>
    <VendorInventoryControls />
  </main>;
}
