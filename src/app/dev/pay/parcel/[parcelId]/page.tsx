import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { hasSupabaseEnv } from "@/lib/env";
import { requireCustomer } from "@/lib/auth";
import { zar } from "@/lib/money";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { MockParcelPayButton } from "./pay-button";

export const dynamic = "force-dynamic";

export default async function MockParcelPayment({ params }: { params: Promise<{ parcelId: string }> }) {
  if (process.env.NODE_ENV === "production" || (process.env.PAYMENT_PROVIDER ?? "mock") !== "mock") notFound();
  if (!hasSupabaseEnv()) return notFound();
  const { parcelId } = await params;
  const user = await requireCustomer();
  const { data: parcel } = await supabaseAdmin().from("parcel_deliveries")
    .select("id,fare_cents,payment_status").eq("id", parcelId).eq("customer_id", user.id).maybeSingle();
  if (!parcel) notFound();
  if (parcel.payment_status === "paid") redirect(`/parcels/${parcel.id}?payment=paid`);
  if (parcel.payment_status !== "pending") redirect(`/parcels/${parcel.id}?payment=failed`);
  return <main className="mx-auto min-h-screen max-w-lg px-4 py-10">
    <Link className="font-bold text-[var(--primary-700)]" href={`/parcels/${parcel.id}`}>{"<"} Back to parcel</Link>
    <section className="card mt-8 p-6">
      <p className="text-sm font-bold text-[var(--warn)]">Development payment simulator</p>
      <h1 className="mt-2 text-2xl font-black">Test parcel checkout</h1>
      <p className="mt-3 text-[var(--text-2)]">This local mock does not charge a card. It updates this parcel for testing only.</p>
      <div className="my-6 flex justify-between border-t border-[var(--line)] pt-4"><span>Total</span><strong>{zar(parcel.fare_cents)}</strong></div>
      <MockParcelPayButton parcelId={parcel.id} />
    </section>
  </main>;
}
