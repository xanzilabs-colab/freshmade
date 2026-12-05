import { hasSupabaseEnv } from "@/lib/env";
import { requireVendor } from "@/lib/auth";
import { VendorHome } from "@/components/vendor/vendor-home";
import { getVendorWallet } from "@/lib/vendor-wallet";

export const dynamic = "force-dynamic";
export default async function VendorDashboard() {
  if (!hasSupabaseEnv()) return <main className="mx-auto max-w-3xl p-5"><h1 className="text-2xl font-black">Configure Supabase</h1><p className="mt-2">Set up the environment to use the vendor dashboard.</p></main>;
  const { vendor } = await requireVendor();
  const wallet = await getVendorWallet(vendor.id);
  return <VendorHome vendor={vendor} wallet={wallet} />;
}
