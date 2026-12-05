import Link from "next/link";
import { notFound } from "next/navigation";
import { createHash } from "node:crypto";
import { hasSupabaseEnv } from "@/lib/env";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { ClaimForm } from "@/components/vendor/claim-form";

export const dynamic = "force-dynamic";
export default async function ClaimVendor({ params }: { params: Promise<{ token: string }> }) {
  if (!hasSupabaseEnv()) notFound();
  const { token } = await params;
  const hash = createHash("sha256").update(token).digest("hex");
  const { data: claim } = await supabaseAdmin().from("vendor_claim_tokens").select("expires_at,used_at,vendors(business_name)").eq("token_hash", hash).maybeSingle();
  const vendor = claim?.vendors?.[0] ?? null;
  if (!claim || claim.used_at || new Date(claim.expires_at) < new Date() || !vendor) notFound();
  return <main className="grid min-h-screen place-items-center px-4"><section className="card w-full max-w-md p-6"><Link href="/" className="font-bold text-[var(--primary-700)]">Freshamade</Link><p className="mt-8 text-sm font-bold uppercase tracking-widest text-[var(--primary-700)]">Business claim</p><h1 className="mt-2 text-3xl font-black">Is this your business?</h1><p className="mt-3 text-[var(--text-2)]">Claim <strong>{vendor.business_name}</strong> to manage your menu and orders. This link is private and can only be used once.</p><ClaimForm token={token} businessName={vendor.business_name} /></section></main>;
}
