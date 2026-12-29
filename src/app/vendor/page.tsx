import { hasSupabaseEnv } from "@/lib/env";
import { requireVendor } from "@/lib/auth";
import { VendorHome } from "@/components/vendor/vendor-home";
import { getVendorWallet } from "@/lib/vendor-wallet";
import { HttpError } from "@/lib/errors";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";
export default async function VendorDashboard() {
  if (!hasSupabaseEnv()) return <main className="vendor-page"><div className="card" style={{ padding: 22 }}><h1>Configure Supabase</h1><p className="vendor-sub">Set up the environment to use the vendor dashboard.</p></div></main>;
  const { vendor } = await requireVendor().catch((error: unknown) => {
    if (error instanceof HttpError && (error.status === 401 || error.status === 403)) {
      console.warn("Vendor dashboard access check redirected to sign-in.", {
        status: error.status,
        reason: error.message,
      });
      redirect("/vendor/login");
    }
    throw error;
  });
  const wallet = await getVendorWallet(vendor.id);
  return <VendorHome vendor={vendor} wallet={wallet} />;
}