import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { hasSupabaseEnv } from "@/lib/env";
import { requireCustomer } from "@/lib/auth";
import { zar } from "@/lib/money";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { MockPayButton } from "./pay-button";

export const dynamic = "force-dynamic";

export default async function MockPayment({ params }: { params: Promise<{ groupId: string }> }) {
  if (process.env.NODE_ENV === "production" || process.env.PAYMENT_PROVIDER !== "mock") notFound();
  if (!hasSupabaseEnv()) return notFound();
  const { groupId } = await params;
  const user = await requireCustomer();
  const { data: group } = await supabaseAdmin().from("checkout_groups").select("id,total_cents,payment_status").eq("id", groupId).eq("customer_id", user.id).maybeSingle();
  if (!group) notFound();
  if (group.payment_status === "paid") redirect("/orders?paid=" + group.id);
  return <main className="mx-auto min-h-screen max-w-lg px-4 py-10"><Link className="font-bold text-[var(--primary-700)]" href="/cart">{"<"} Back to cart</Link><section className="card mt-8 p-6"><p className="text-sm font-bold text-[var(--warn)]">Development payment simulator</p><h1 className="mt-2 text-2xl font-black">Test checkout</h1><p className="mt-3 text-[var(--text-2)]">This local mock does not charge a card. It marks this order as paid for testing only.</p><div className="my-6 flex justify-between border-t border-[var(--line)] pt-4"><span>Total</span><strong>{zar(group.total_cents)}</strong></div><MockPayButton groupId={group.id} /></section></main>;
}
