import Link from "next/link";
import { notFound } from "next/navigation";
import { hasSupabaseEnv } from "@/lib/env";
import { requireVendor } from "@/lib/auth";
import { zar } from "@/lib/money";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { MockAdPayButton } from "./pay-button";

export const dynamic = "force-dynamic";

export default async function MockAdPayment({ params }: { params: Promise<{ reference: string }> }) {
  if (process.env.NODE_ENV === "production" || process.env.PAYMENT_PROVIDER !== "mock") notFound();
  if (!hasSupabaseEnv()) return notFound();
  const { reference } = await params;
  const { vendor } = await requireVendor();
  const { data: campaign, error } = await supabaseAdmin().from("ad_campaigns")
    .select("id,price,payment_status,status")
    .eq("merchant_id", vendor.id)
    .eq("paystack_reference", reference)
    .maybeSingle();
  if (error || !campaign) notFound();
  if (campaign.payment_status === "paid") return <main className="mx-auto min-h-screen max-w-lg px-4 py-10">
    <section className="card mt-8 p-6"><h1 className="text-2xl font-black">Payment already confirmed</h1><p className="mt-3 text-[var(--text-2)]">Your campaign is live or has been updated by an administrator.</p><Link className="btn btn-primary mt-5" href="/vendor/promotions">View campaign</Link></section>
  </main>;

  return <main className="mx-auto min-h-screen max-w-lg px-4 py-10">
    <Link className="font-bold text-[var(--primary-700)]" href="/vendor/promotions">{"<"} Back to campaigns</Link>
    <section className="card mt-8 p-6">
      <p className="text-sm font-bold text-[var(--warn)]">Development payment simulator</p>
      <h1 className="mt-2 text-2xl font-black">Test ad payment</h1>
      <p className="mt-3 text-[var(--text-2)]">This local mock does not charge a card. It marks the campaign as paid for testing only.</p>
      <div className="my-6 flex justify-between border-t border-[var(--line)] pt-4"><span>Campaign total</span><strong>{zar(Math.round(Number(campaign.price) * 100))}</strong></div>
      <MockAdPayButton reference={reference} />
    </section>
  </main>;
}
