import Link from "next/link";
import { createHash } from "node:crypto";
import { hasSupabaseEnv } from "@/lib/env";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { oneRelation } from "@/lib/supabase/relations";
import { ClaimForm } from "@/components/vendor/claim-form";

export const dynamic = "force-dynamic";

function ClaimMessage({ title, children }: { title: string; children: React.ReactNode }) {
  return <main className="vendor-centered-page grid min-h-screen place-items-center px-4"><section className="card w-full max-w-md p-6">
    <Link href="/" className="font-bold text-[var(--primary-700)]">Freshamade</Link>
    <p className="mt-8 text-sm font-bold uppercase tracking-widest text-[var(--primary-700)]">Business claim</p>
    <h1 className="mt-2 text-3xl font-black">{title}</h1>
    <p className="mt-3 text-[var(--text-2)]">{children}</p>
  </section></main>;
}

export default async function ClaimVendor({ params }: { params: Promise<{ token: string }> }) {
  if (!hasSupabaseEnv()) {
    return <ClaimMessage title="Claiming is not configured">This deployment is missing its Supabase server configuration. Check the production environment variables and redeploy.</ClaimMessage>;
  }
  const { token } = await params;
  const hash = createHash("sha256").update(token).digest("hex");
  const { data: claim, error } = await supabaseAdmin().from("vendor_claim_tokens")
    .select("expires_at,used_at,vendors(business_name,owner_id)")
    .eq("token_hash", hash)
    .maybeSingle();
  if (error) {
    console.error("Could not verify vendor claim link.", error);
    return <ClaimMessage title="Could not verify this link">The app could not check this claim link with Supabase. Check the production Supabase configuration and database availability, then generate a fresh link.</ClaimMessage>;
  }
  const vendor = oneRelation(claim?.vendors);
  if (!claim || !vendor) {
    return <ClaimMessage title="This claim link was not found">This link does not exist in the database connected to this deployment. Make sure the claim-link script and Vercel use the same Supabase project, then generate a new link.</ClaimMessage>;
  }
  if (claim.used_at || vendor.owner_id) {
    return <ClaimMessage title="This business has already been claimed">This one-time claim link can no longer be used. Contact the Freshamade administrator if you need help accessing the business account.</ClaimMessage>;
  }
  if (new Date(claim.expires_at) < new Date()) {
    return <ClaimMessage title="This claim link has expired">Claim links are valid for 24 hours. Generate a fresh link and open it before it expires.</ClaimMessage>;
  }
  return <main className="vendor-centered-page grid min-h-screen place-items-center px-4"><section className="card w-full max-w-md p-6"><Link href="/" className="font-bold text-[var(--primary-700)]">Freshamade</Link><p className="mt-8 text-sm font-bold uppercase tracking-widest text-[var(--primary-700)]">Business claim</p><h1 className="mt-2 text-3xl font-black">Is this your business?</h1><p className="mt-3 text-[var(--text-2)]">Claim <strong>{vendor.business_name}</strong> to manage your menu and orders. This link is private and can only be used once.</p><ClaimForm token={token} businessName={vendor.business_name} /></section></main>;
}
