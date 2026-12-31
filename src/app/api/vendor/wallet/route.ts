import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { onlyPayShapEnabled } from "@/lib/env";

const Request = z.object({ amount: z.number().positive() });
export async function GET() {
  try {
    const { vendor } = await requireVendor();
    const admin = supabaseAdmin();
    const [{ data: wallet, error }, { data: entries, error: entriesError }, { data: payouts, error: payoutsError }, { data: bank, error: bankError }, { data: feeLedger, error: feeLedgerError }] = await Promise.all([
      admin.rpc("payout_summary", { p_user_id: vendor.owner_id, p_user_role: "vendor" }).single(),
      admin.from("ledger_entries").select("id,type,amount_cents,created_at,memo,available_at,order_id").eq("vendor_id", vendor.id).is("voided_at", null).order("created_at", { ascending: false }).limit(50),
      admin.from("payout_requests").select("id,amount,status,eft_reference,created_at,approved_at,completed_at").eq("user_id", vendor.owner_id).eq("user_role", "vendor").order("created_at", { ascending: false }).limit(50),
      admin.from("vendor_private").select("bank_name,account_holder,account_number_enc").eq("vendor_id", vendor.id).maybeSingle(),
      admin.from("payshap_vendor_fee_ledger").select("amount_cents").eq("vendor_id", vendor.id).is("settled_at", null),
    ]);
    if (error) throw error;
    if (entriesError) throw entriesError;
    if (payoutsError) throw payoutsError;
    if (bankError) throw bankError;
    if (feeLedgerError) throw feeLedgerError;
    const payshapFeesOwedCents = (feeLedger ?? []).reduce((sum, entry) => sum + Number(entry.amount_cents), 0);
    if (onlyPayShapEnabled()) {
      return Response.json({
        wallet,
        entries: entries ?? [],
        payouts: [],
        payoutsDisabled: true,
        payshapFeesOwedCents,
        bankDetailsSaved: false,
        onlyPayShap: true,
      });
    }
    return Response.json({
      wallet,
      entries: entries ?? [],
      payouts: payouts ?? [],
      bankDetailsSaved: Boolean(bank?.bank_name && bank.account_holder && bank.account_number_enc),
      onlyPayShap: onlyPayShapEnabled(),
      payshapFeesOwedCents,
    });
  } catch (error) { return toResponse(error); }
}
export async function POST(request: Request) {
  try {
    const { vendor } = await requireVendor();
    if (onlyPayShapEnabled()) {
      throw new HttpError(409, "Vendor payouts are disabled in PayShap-only mode.");
    }
    const { amount } = Request.parse(await request.json());
    const { data, error } = await supabaseAdmin().rpc("request_payout", {
      p_user_id: vendor.owner_id,
      p_user_role: "vendor",
      p_amount: amount,
    });
    if (error) {
      const messages: Record<string, string> = { bank_details_required: "Add your bank details before requesting a payout.", insufficient_balance: "Your available balance is too low.", invalid_amount: "Enter a valid payout amount." };
      throw new HttpError(409, messages[error.message] ?? "Could not request a payout.");
    }
    return Response.json({ payout: data });
  } catch (error) { return toResponse(error); }
}
