import { requireRole } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { BoostPricingAdmin } from "@/components/admin/boost-pricing-admin";

export default async function AdminBoostPricingPage() {
  await requireRole("admin");
  const admin = supabaseAdmin();
  const { data } = await admin.from("boost_pricing")
    .select("id,option_type,label,duration_hours,duration_days,price_cents,discount_from_days,discount_percent,is_active")
    .order("duration_days").order("duration_hours");
  return <main className="admin-page">
    <h1>Boost pricing</h1>
    <BoostPricingAdmin initialPricing={data ?? []} />
  </main>;
}
