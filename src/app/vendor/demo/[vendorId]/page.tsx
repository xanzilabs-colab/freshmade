import { notFound } from "next/navigation";
import { hasSupabaseEnv } from "@/lib/env";
import { requireVendor } from "@/lib/auth";
import { VendorHome } from "@/components/vendor/vendor-home";
import { getVendorWallet } from "@/lib/vendor-wallet";

export const dynamic = "force-dynamic";

export default async function DemoVendorWorkspace({ params }: { params: Promise<{ vendorId: string }> }) {
  if (!hasSupabaseEnv()) return <main className="mx-auto max-w-3xl p-5">Configure Supabase to open the vendor workspace.</main>;
  const { vendorId } = await params;
  const { vendor } = await requireVendor();
  if (vendor.id !== vendorId || !vendor.is_demo) notFound();
  const wallet = await getVendorWallet(vendor.id);
  return <VendorHome vendor={vendor} wallet={wallet} />;
}
