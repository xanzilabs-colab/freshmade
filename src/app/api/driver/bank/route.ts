import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { decryptBankAccount, encryptBankAccount } from "@/lib/crypto";
import { HttpError, toResponse } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { SOUTH_AFRICAN_ACCOUNT_TYPES } from "@/lib/vendor-banking";

const BankInput = z.object({
  bankName: z.string().trim().min(2).max(100),
  bankCode: z.string().trim().min(2).max(20),
  accountType: z.enum(SOUTH_AFRICAN_ACCOUNT_TYPES),
  accountHolder: z.string().trim().min(2).max(80),
  accountNumber: z.string().trim().regex(/^\d{6,20}$/),
  branchCode: z.string().trim().regex(/^\d{3,10}$/),
});

export async function GET() {
  try {
    const user = await requireRole("driver");
    const { data: profile, error: profileError } = await supabaseAdmin().from("driver_profiles")
      .select("is_demo").eq("user_id", user.id).single();
    if (profileError) throw profileError;
    if (profile.is_demo) throw new HttpError(403, "Demo driver accounts cannot save payout bank details.");
    const { data, error } = await supabaseAdmin().from("driver_private")
      .select("bank_name,bank_code,account_type,account_holder,account_number_enc,branch_code")
      .eq("driver_id", user.id).maybeSingle();
    if (error) throw error;
    return Response.json({
      bank: data ? {
        bankName: data.bank_name,
        bankCode: data.bank_code,
        accountType: data.account_type,
        accountHolder: data.account_holder,
        branchCode: data.branch_code,
        accountLast4: decryptBankAccount(data.account_number_enc).slice(-4),
      } : null,
    }, { headers: { "Cache-Control": "private, no-store" } });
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
    if (profile.is_demo) throw new HttpError(403, "Demo driver accounts cannot save payout bank details.");
    const input = BankInput.parse(await request.json());
    const admin = supabaseAdmin();
    const { error } = await admin.from("driver_private").upsert({
      driver_id: user.id,
      bank_name: input.bankName,
      bank_code: input.bankCode,
      account_type: input.accountType,
      account_holder: input.accountHolder,
      account_number_enc: encryptBankAccount(input.accountNumber),
      branch_code: input.branchCode,
      paystack_recipient_code: null,
      paystack_recipient_mode: null,
    }, { onConflict: "driver_id" });
    if (error) throw error;
    const { error: payoutDetailsError } = await admin.from("driver_profiles").update({
      bank_name: input.bankName,
      account_holder_name: input.accountHolder,
      account_number: input.accountNumber,
      branch_code: input.branchCode,
    }).eq("user_id", user.id);
    if (payoutDetailsError) throw payoutDetailsError;
    const { data: driver, error: driverError } = await admin.from("driver_profiles")
      .select("manually_onboarded").eq("user_id", user.id).single();
    if (driverError) throw driverError;
    if (driver.manually_onboarded) {
      const { error: auditError } = await admin.from("manual_driver_audit").insert({
        driver_id: user.id,
        actor_id: user.id,
        event: "driver_bank_details_updated",
      });
      if (auditError) throw auditError;
    }
    return Response.json({ saved: true, accountLast4: input.accountNumber.slice(-4) });
  } catch (error) {
    return toResponse(error);
  }
}
