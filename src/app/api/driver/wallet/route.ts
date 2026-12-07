import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { getDriverWallet } from "@/lib/driver-wallet";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Request = z.object({ amountCents: z.number().int().positive() });

export async function GET() {
  try {
    const user = await requireRole("driver");
    const admin = supabaseAdmin();
    const [{ data: profile, error: profileError }, { data: payouts, error: payoutError }] = await Promise.all([
      admin.from("driver_profiles").select("is_demo").eq("user_id", user.id).single(),
      admin.from("driver_payouts").select("id,amount_cents,status,requested_at,paid_at,reference").eq("driver_id", user.id).order("requested_at", { ascending: false }).limit(50),
    ]);
    if (profileError) throw profileError;
    if (payoutError) throw payoutError;
    const wallet = await getDriverWallet(user.id, profile.is_demo);
    return Response.json({ wallet, payouts: payouts ?? [] }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return toResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireRole("driver");
    const { data: profile, error: profileError } = await supabaseAdmin().from("driver_profiles")
      .select("is_demo").eq("user_id", user.id).single();
    if (profileError) throw profileError;
    if (profile.is_demo) throw new HttpError(403, "Demo driver accounts cannot request payouts.");
    const { amountCents } = Request.parse(await request.json());
    const { data, error } = await supabaseAdmin().rpc("request_driver_payout", { p_driver: user.id, p_amount: amountCents });
    if (error) {
      const messages: Record<string, string> = {
        bank_details_required: "Add and save your payout bank details first.",
        insufficient_balance: "Your available balance is too low.",
        payout_below_minimum: "The payout is below the minimum amount.",
      };
      throw new HttpError(409, messages[error.message] ?? "Could not request a payout.");
    }
    return Response.json({ payoutId: data });
  } catch (error) {
    return toResponse(error);
  }
}
