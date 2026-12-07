import { hasSupabaseEnv } from "@/lib/env";
import { requireVendor } from "@/lib/auth";
import { VendorHome } from "@/components/vendor/vendor-home";
import { getVendorWallet } from "@/lib/vendor-wallet";

export const dynamic = "force-dynamic";
export default async function VendorDashboard() {
  if (!hasSupabaseEnv()) return <main className="vendor-page"><div className="card" style={{ padding: 22 }}><h1>Configure Supabase</h1><p className="vendor-sub">Set up the environment to use the vendor dashboard.</p></div></main>;
  const { vendor } = await requireVendor();
  const wallet = await getVendorWallet(vendor.id);
  return <VendorHome vendor={vendor} wallet={wallet} />;
}