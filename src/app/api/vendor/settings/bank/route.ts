import { z } from "zod";
import { requireVendor } from "@/lib/auth";
import { decryptBankAccount, encryptBankAccount } from "@/lib/crypto";
import { HttpError, toResponse } from "@/lib/errors";
import { signedVendorPrivateDocument } from "@/lib/vendor-private-documents";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { SOUTH_AFRICAN_ACCOUNT_TYPES } from "@/lib/vendor-banking";
import { onlyPayShapEnabled } from "@/lib/env";

const Bank = z.object({
  bankName: z.string().trim().min(2).max(100),
  bankCode: z.string().trim().min(2).max(20),
  accountType: z.enum(SOUTH_AFRICAN_ACCOUNT_TYPES),
  accountHolder: z.string().trim().min(2).max(80),
  accountNumber: z.string().trim().regex(/^\d{6,20}$/),
  branchCode: z.string().trim().regex(/^\d{3,10}$/),
});

export async function GET() {
  try {
    if (onlyPayShapEnabled()) {
      throw new HttpError(409, "Payout bank details are disabled in PayShap-only mode.");
    }
    const { vendor } = await requireVendor();
    const { data, error } = await supabaseAdmin().from("vendor_private").select("bank_name,bank_code,account_type,account_holder,account_number_enc,branch_code,bank_proof_path").eq("vendor_id", vendor.id).maybeSingle();
    if (error) throw error;
    const accountNumber = data?.account_number_enc ? decryptBankAccount(data.account_number_enc) : null;
    const bankProofUrl = await signedVendorPrivateDocument(data?.bank_proof_path ?? null);
    return Response.json({ bank: data ? { bankName: data.bank_name, bankCode: data.bank_code, accountType: data.account_type, accountHolder: data.account_holder, branchCode: data.branch_code, accountLast4: accountNumber?.slice(-4) ?? null, bankProofOnFile: Boolean(data.bank_proof_path), bankProofUrl } : null }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return toResponse(error); }
}

export async function POST(request: Request) {
  try {
    if (onlyPayShapEnabled()) {
      throw new HttpError(409, "Payout bank details are disabled in PayShap-only mode.");
    }
    const { vendor } = await requireVendor();
    const input = Bank.parse(await request.json());
    const admin = supabaseAdmin();
    const { error } = await admin.from("vendor_private").upsert({
      vendor_id: vendor.id,
      bank_name: input.bankName,
      bank_code: input.bankCode,
      account_type: input.accountType,
      account_holder: input.accountHolder,
      account_number_enc: encryptBankAccount(input.accountNumber),
      branch_code: input.branchCode,
    }, { onConflict: "vendor_id" });
    if (error) throw error;
    const { error: payoutDetailsError } = await admin.from("vendors").update({
      bank_name: input.bankName,
      account_holder_name: input.accountHolder,
      account_number: input.accountNumber,
      branch_code: input.branchCode,
    }).eq("id", vendor.id);
    if (payoutDetailsError) throw payoutDetailsError;
    return Response.json({ saved: true });
  } catch (error) { return toResponse(error); }
}
