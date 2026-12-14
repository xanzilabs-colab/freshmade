import Link from "next/link";
import { hasSupabaseEnv } from "@/lib/env";
import { requireVendor } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { zar } from "@/lib/money";
import { PayoutRequest } from "@/components/vendor/payout-request";
import { VendorPayoutSchedule } from "@/components/vendor/vendor-payout-schedule";
import { isPaystackTestMode } from "@/lib/payments";

export const dynamic = "force-dynamic";
export default async function WalletPage() {
  if (!hasSupabaseEnv()) return <main className="p-6">Configure Supabase to view your wallet.</main>;
  const { vendor } = await requireVendor();
  const paystackTestMode = isPaystackTestMode();
  const { data: entries, error } = await supabaseAdmin().from("ledger_entries")
      .select("id,type,amount_cents,created_at,memo,available_at")
      .eq("vendor_id", vendor.id).is("voided_at", null)
      .order("created_at", { ascending: false }).limit(30);
  if (error) throw error;

  return <main className="vendor-page vendor-wallet-page mx-auto max-w-3xl px-4 py-6">
    <Link href="/vendor" className="text-sm font-bold text-[var(--primary-700)]">{"<"} Vendor home</Link>
    <p className="vendor-page-kicker">Sales and payouts</p>
    <h1 className="my-2 text-3xl font-black">Earnings and payouts</h1>
    <p className="vendor-page-intro">Track completed sales, request payouts and set a recurring request schedule.</p>
    {paystackTestMode
      ? <p className="fm-snackbar fm-snackbar--info" role="status">Paystack test mode is active. Test transactions do not create real sale earnings or payouts; previous test orders remain excluded. Cash collected directly by you also does not appear in this wallet.</p>
      : <p className="mt-4 text-sm text-[var(--text-2)]">Cash collected directly by you does not appear in the Fetcha wallet.</p>}
    <PayoutRequest />
    <VendorPayoutSchedule />
    <section className="vendor-wallet-activity card mt-6 p-4" aria-labelledby="vendor-wallet-activity-heading">
      <div className="vendor-sec-h"><h2 id="vendor-wallet-activity-heading">Recent wallet activity</h2><Link href="/vendor/orders">Orders</Link></div>
      {entries?.length ? <div>{entries.map((entry) => {
        const state = entry.type === "payout" ? "Payout" : entry.available_at && Date.parse(entry.available_at) <= Date.now() ? "Available" : "Pending";
        return <article className="vendor-wallet-entry" key={entry.id}>
          <div><strong>{entry.memo || (entry.type === "sale" ? "Sale" : entry.type)}</strong><small>{state} · {new Intl.DateTimeFormat("en-ZA", { dateStyle: "medium", timeStyle: "short" }).format(new Date(entry.created_at))}</small></div>
          <b>{zar(entry.amount_cents)}</b>
        </article>;
      })}</div> : <p className="vendor-wallet-empty">No wallet activity yet. Paid order earnings and payouts will appear here.</p>}
    </section>
  </main>;
}
