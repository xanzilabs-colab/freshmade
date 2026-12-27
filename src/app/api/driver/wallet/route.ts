import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { getDriverWallet } from "@/lib/driver-wallet";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { requireDriverOnboardingComplete } from "@/lib/driver-onboarding";

const Request = z.object({ amount: z.number().positive() });

export async function GET() {
  try {
    const user = await requireRole("driver");
    await requireDriverOnboardingComplete(user.id);
    const admin = supabaseAdmin();
    const [{ data: profile, error: profileError }, { data: payouts, error: payoutError }, { data: wallet, error: walletError }, { data: bank, error: bankError }] = await Promise.all([
      admin.from("driver_profiles").select("is_demo").eq("user_id", user.id).single(),
      admin.from("payout_requests").select("id,amount,status,eft_reference,created_at,approved_at,completed_at").eq("user_id", user.id).eq("user_role", "driver").order("created_at", { ascending: false }).limit(50),
      admin.rpc("payout_summary", { p_user_id: user.id, p_user_role: "driver" }).single(),
      admin.from("driver_private").select("bank_name,account_holder,account_number_enc").eq("driver_id", user.id).maybeSingle(),
    ]);
    if (profileError) throw profileError;
    if (payoutError) throw payoutError;
    if (walletError) throw walletError;
    if (bankError) throw bankError;
    const legacyWallet = await getDriverWallet(user.id, profile.is_demo);
    return Response.json({
      wallet,
      legacyWallet,
      payouts: payouts ?? [],
      bankDetailsSaved: Boolean(bank?.bank_name && bank.account_holder && bank.account_number_enc),
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireRole("driver");
    await requireDriverOnboardingComplete(user.id);
    const { data: profile, error: profileError } = await supabaseAdmin().from("driver_profiles")
      .select("is_demo").eq("user_id", user.id).single();
    if (profileError) throw profileError;
    if (profile.is_demo) throw new HttpError(403, "Demo driver accounts cannot request payouts.");
    const { amount } = Request.parse(await request.json());
    const { data, error } = await supabaseAdmin().rpc("request_payout", {
      p_user_id: user.id,
      p_user_role: "driver",
      p_amount: amount,
    });
    if (error) {
      const messages: Record<string, string> = {
        bank_details_required: "Add and save your payout bank details first.",
        insufficient_balance: "Your available balance is too low.",
      };
      throw new HttpError(409, messages[error.message] ?? "Could not request a payout.");
    }
    return Response.json({ payout: data });
  } catch (error) {
    return toResponse(error);
  }
}
