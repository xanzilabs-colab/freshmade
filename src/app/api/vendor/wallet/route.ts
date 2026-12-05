import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

const Request = z.object({ amountCents: z.number().int().positive() });
export async function GET() {
  try {
    const { vendor } = await requireVendor();
    const admin = supabaseAdmin();
    const [{ data: wallet, error }, { data: entries, error: entriesError }, { data: payouts, error: payoutsError }] = await Promise.all([
      admin.rpc("vendor_wallet", { p_vendor: vendor.id }).single(),
      admin.from("ledger_entries").select("id,type,amount_cents,created_at,memo,available_at,order_id").eq("vendor_id", vendor.id).is("voided_at", null).order("created_at", { ascending: false }).limit(50),
      admin.from("payouts").select("id,amount_cents,status,requested_at,paid_at,reference").eq("vendor_id", vendor.id).order("requested_at", { ascending: false }).limit(50),
    ]);
    if (error) throw error;
    if (entriesError) throw entriesError;
    if (payoutsError) throw payoutsError;
    return Response.json({ wallet, entries: entries ?? [], payouts: payouts ?? [] });
  } catch (error) { return toResponse(error); }
}
export async function POST(request: Request) {
  try {
    const { vendor } = await requireVendor();
    const { amountCents } = Request.parse(await request.json());
    const { data, error } = await supabaseAdmin().rpc("request_payout", { p_vendor: vendor.id, p_amount: amountCents });
    if (error) {
      const messages: Record<string, string> = { bank_details_required: "Add your bank details before requesting a payout.", insufficient_balance: "Your available balance is too low.", payout_below_minimum: "The payout is below the minimum amount." };
      throw new HttpError(409, messages[error.message] ?? "Could not request a payout.");
    }
    return Response.json({ payoutId: data });
  } catch (error) { return toResponse(error); }
}
