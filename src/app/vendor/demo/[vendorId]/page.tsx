import { notFound } from "next/navigation";
import { hasSupabaseEnv } from "@/lib/env";
import { VendorHome } from "@/components/vendor/vendor-home";
import { getVendorWallet } from "@/lib/vendor-wallet";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServer } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function DemoVendorWorkspace({ params }: { params: Promise<{ vendorId: string }> }) {
  if (!hasSupabaseEnv()) return <main className="mx-auto max-w-3xl p-5">Configure Supabase to open the vendor workspace.</main>;
  const { vendorId } = await params;
  const admin = supabaseAdmin();
  const { data: vendor, error: vendorError } = await admin.from("vendors")
    .select("id,business_name,status,is_checked_in,is_demo,owner_id,department")
    .eq("id", vendorId)
    .eq("is_demo", true)
    .not("owner_id", "is", null)
    .maybeSingle();
  if (vendorError) throw vendorError;
  if (!vendor) notFound();

  const { owner_id: ownerId, ...previewVendor } = vendor;
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  const wallet = await getVendorWallet(vendor.id);
  if (user && user.id === ownerId) {
    const { data: profile, error: profileError } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
    if (profileError) throw profileError;
    if (profile?.role === "vendor") return <VendorHome vendor={previewVendor} wallet={wallet} />;
  }

  const { data: orders, error: ordersError } = await admin.from("orders")
    .select("id,number,service_number,status,fulfilment,total_cents,created_at,ready_eta,ready_at,prep_minutes,is_immediate,checkout_groups(contact_name,payment_method,payment_status,service_number),order_items(name_snapshot,quantity,line_total_cents,options_snapshot)")
    .eq("vendor_id", vendor.id)
    .eq("is_demo", true)
    .order("created_at", { ascending: false })
    .limit(30);
  if (ordersError) throw ordersError;
  return <VendorHome vendor={previewVendor} wallet={wallet} readOnly initialOrders={orders ?? []} />;
}
