import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireCustomer } from "@/lib/auth";
import { hasSupabaseEnv } from "@/lib/env";
import { zar } from "@/lib/money";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { MockWalletPayButton } from "./pay-button";

export const dynamic = "force-dynamic";

export default async function MockWalletDeposit({ params }: { params: Promise<{ reference: string }> }) {
  if (process.env.NODE_ENV === "production" || (process.env.PAYMENT_PROVIDER ?? "mock") !== "mock" || !hasSupabaseEnv()) notFound();
  const { reference } = await params;
  const user = await requireCustomer();
  const { data: transaction, error } = await supabaseAdmin().from("customer_wallet_transactions")
    .select("reference,amount_cents,status,is_demo").eq("reference", reference)
    .eq("customer_id", user.id).eq("type", "deposit").maybeSingle();
  if (error) throw error;
  if (!transaction) notFound();
  if (transaction.status === "completed") redirect("/account/wallet?deposit=paid");
  if (transaction.status !== "pending") redirect("/account/wallet?deposit=failed");

  return <main className="mx-auto min-h-screen max-w-lg px-4 py-10">
    <Link className="font-bold text-[var(--primary-700)]" href="/account/wallet">‹ Back to wallet</Link>
    <section className="card mt-8 p-6">
      <p className="text-sm font-bold text-[var(--warn)]">DEMO PAYMENT — NOT REAL MONEY</p>
      <h1 className="mt-2 text-2xl font-black">Add wallet funds</h1>
      <p className="mt-3 text-[var(--text-2)]">This local mock simulates a Paystack payment. It does not charge a card or add real money. The wallet transaction will be marked DEMO / MOCK.</p>
      <div className="my-6 flex justify-between border-t border-[var(--line)] pt-4"><span>Demo deposit</span><strong>{zar(transaction.amount_cents)}</strong></div>
      <MockWalletPayButton reference={transaction.reference} />
    </section>
  </main>;
}
