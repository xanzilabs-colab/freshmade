import { requireCustomer } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await requireCustomer();
    const admin = supabaseAdmin();
    const [{ data: wallet, error: walletError }, { data: transactions, error: transactionsError }, { data: profile, error: profileError }] = await Promise.all([
      admin.from("customer_wallets")
        .select("wallet_id,balance_cents,pin_hash")
        .eq("customer_id", user.id).maybeSingle(),
      admin.from("customer_wallet_transactions")
        .select("id,type,status,amount_cents,balance_after_cents,provider,provider_reference,related_wallet_id,is_demo,description,created_at")
        .eq("customer_id", user.id).order("created_at", { ascending: false }).limit(100),
      admin.from("profiles").select("fetcha_id,is_guest").eq("id", user.id).single(),
    ]);
    if (walletError) throw walletError;
    if (transactionsError) throw transactionsError;
    if (profileError) throw profileError;
    if (!wallet) throw new HttpError(404, "Your Fetcha wallet could not be found.");
    return Response.json({
      wallet: {
        walletId: wallet.wallet_id,
        balanceCents: wallet.balance_cents,
        hasPin: Boolean(wallet.pin_hash),
      },
      fetchaId: profile.fetcha_id,
      savedAccount: !profile.is_guest,
      paymentEmail: user.email ?? null,
      paymentMode: (process.env.PAYMENT_PROVIDER ?? "mock") === "mock"
        ? "mock"
        : process.env.PAYSTACK_MODE === "test" ? "paystack_test" : "paystack",
      transactions: transactions ?? [],
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}
