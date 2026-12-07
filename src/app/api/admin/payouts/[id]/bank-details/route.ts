import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { decryptBankAccount } from "@/lib/crypto";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireRole("admin");
    const { id } = await params;
    const payoutId = z.string().uuid().parse(id);
    const admin = supabaseAdmin();
    const { data: payout, error: payoutError } = await admin.from("payouts").select("id,vendor_id,status").eq("id", payoutId).eq("status", "requested").maybeSingle();
    if (payoutError) throw payoutError;
    if (!payout) throw new HttpError(404, "Pending payout not found.");
    const { data: bank, error: bankError } = await admin.from("vendor_private").select("bank_name,account_type,account_holder,account_number_enc,branch_code").eq("vendor_id", payout.vendor_id).maybeSingle();
    if (bankError) throw bankError;
    if (!bank?.account_number_enc || !bank.bank_name || !bank.account_holder || !bank.branch_code) throw new HttpError(409, "Vendor bank details are incomplete.");
    const accountNumber = decryptBankAccount(bank.account_number_enc);
    const { error: auditError } = await admin.from("admin_audit").insert({ actor_id: user.id, action: "payout_bank_details_view", target: payout.id, details: { vendor_id: payout.vendor_id } });
    if (auditError) throw auditError;
    return Response.json({ bank: { bankName: bank.bank_name, accountType: bank.account_type, accountHolder: bank.account_holder, accountNumber, branchCode: bank.branch_code } }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return toResponse(error); }
}
