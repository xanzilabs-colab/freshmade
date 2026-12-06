import Link from "next/link";
import { hasSupabaseEnv } from "@/lib/env";
import { requireVendor } from "@/lib/auth";
import { getVendorWallet } from "@/lib/vendor-wallet";
import { zar } from "@/lib/money";
import { PayoutRequest } from "@/components/vendor/payout-request";

export const dynamic = "force-dynamic";
export default async function WalletPage() {
  if (!hasSupabaseEnv()) return <main className="p-6">Configure Supabase to view your wallet.</main>;
  const { vendor } = await requireVendor();
  const wallet = await getVendorWallet(vendor.id);
  return <main className="vendor-page vendor-wallet-page mx-auto max-w-3xl px-4 py-6"><Link href="/vendor" className="text-sm font-bold text-[var(--primary-700)]">← Vendor home</Link><p className="vendor-page-kicker">Sales and payouts</p><h1 className="my-2 text-3xl font-black">Your wallet</h1><p className="vendor-page-intro">Keep track of completed orders, upcoming payouts and your available balance.</p><div className="vendor-wallet-summary grid gap-3 sm:grid-cols-3">{[["Available", wallet.available_cents], ["Pending", wallet.pending_cents], ["Paid out", wallet.paid_out_cents]].map(([title, amount]) => <section key={String(title)} className="vendor-wallet-card card p-4"><p className="text-sm text-[var(--text-2)]">{title}</p><strong className="mt-2 block text-2xl">{zar(Number(amount))}</strong></section>)}</div><p className="mt-4 text-sm text-[var(--text-2)]">Cash collected directly by you does not appear in the Freshamade wallet.</p><PayoutRequest /></main>;
}
