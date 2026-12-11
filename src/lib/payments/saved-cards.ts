import "server-only";

import { encryptBankAccount } from "@/lib/crypto";
import { HttpError } from "@/lib/errors";
import { supabaseAdmin } from "@/lib/supabase/admin";
import type { PaymentEvent } from "./types";

export async function saveReusableCard(input: {
  customerId: string;
  transactionId: string;
  nickname?: string;
  event: PaymentEvent;
  providerMode: "test" | "live";
  markPaid?: boolean;
}) {
  const authorization = input.event.authorization;
  if (!input.event.authorizationCode || !input.event.authorizationReusable || !authorization?.last4 || !authorization.signature) {
    throw new HttpError(409, "Paystack did not return a reusable card authorization.");
  }
  const admin = supabaseAdmin();
  const { count, error: countError } = await admin.from("payment_methods")
    .select("id", { count: "exact", head: true }).eq("customer_id", input.customerId);
  if (countError) throw countError;
  const { data: saved, error } = await admin.from("payment_methods").upsert({
    customer_id: input.customerId,
    provider_mode: input.providerMode,
    authorization_code_enc: encryptBankAccount(input.event.authorizationCode),
    customer_code: input.event.customerCode ?? "",
    brand: authorization.brand ?? null,
    last4: authorization.last4,
    exp_month: authorization.expMonth ?? null,
    exp_year: authorization.expYear ?? null,
    bank: authorization.bank ?? null,
    signature: authorization.signature,
    nickname: input.nickname?.trim() || "My card",
    reusable: true,
    is_default: count === 0,
  }, { onConflict: "customer_id,signature" }).select("id").single();
  if (error) throw error;
  const { error: transactionError } = await admin.from("payment_transactions")
    .update({
      payment_method_id: saved.id,
      ...(input.markPaid === false ? {} : { status: "paid" }),
    })
    .eq("id", input.transactionId).eq("customer_id", input.customerId);
  if (transactionError) throw transactionError;
  return saved.id;
}
